// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MeterProof
/// @notice Consumers lock their own electricity meter readings on-chain, then check
///         DISCO bills against public billing rules that nobody can secretly change.
/// @dev    TARIFF VALUES ARE SAMPLE VALUES FOR THE DEMO, not real NEPRA rates.
contract MeterProof {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    struct Reading {
        uint64 meterValue; // cumulative units shown on the meter (kWh)
        uint64 takenAt;    // when the photo was taken (unix seconds)
        uint64 lockedAt;   // block time when it was locked on-chain
        bytes32 photoHash; // SHA-256 of the meter photo (the photo stays off-chain)
    }

    struct BillResult {
        uint256 billingDays;  // days between cycle start and the DISCO's reading
        uint256 billedUnits;  // units printed on the bill
        uint256 fairUnits;    // units in a correct 30-day cycle, from locked readings
        uint256 actualUnits;  // what the meter really moved over the billed period
        bool actualKnown;     // true if locked readings cover the DISCO's reading date
        uint256 billedCost;   // paisa, sample tariff
        uint256 fairCost;     // paisa: fair bill + estimate for units moved to next bill
        uint256 overcharge;   // paisa
        bool lateReading;     // reading taken after 30 days
        bool unitMismatch;    // bill shows more units than the meter really moved
        bool lostProtected;   // fair units <= 200 but bill pushed above 200
    }

    struct Flag {
        address consumer;
        string meterNumber;
        string disco;
        string area;
        uint64 cycleStart;
        uint64 billReadingDate;
        uint32 billingDays;
        uint32 billedUnits;
        uint32 fairUnits;
        uint32 actualUnits;
        uint256 overcharge; // paisa
        uint64 flaggedAt;
    }

    struct DiscoStats {
        bool seen;
        uint256 flagCount;
        uint256 totalOvercharge; // paisa
    }

    // ---------------------------------------------------------------------
    // Rules (public, so anyone can read them)
    // ---------------------------------------------------------------------

    uint256 public constant BILLING_DAYS = 30;
    uint256 public constant PROTECTED_LIMIT = 200;      // units
    uint256 public constant MISMATCH_TOLERANCE = 2;     // units
    uint256 public constant MAX_CAPTURE_DELAY = 10 minutes;
    uint256 public constant CLOCK_SKEW = 5 minutes;

    /// @notice In demo mode, readings may carry past dates so we can load 40 days of
    ///         sample history. In production mode a photo must be locked within
    ///         10 minutes of being taken, so nobody can backdate a reading.
    bool public immutable demoMode;
    address public immutable owner;

    // Sample tariff, in paisa per unit. Tiers are incremental.
    uint256[] public protectedLimits;
    uint256[] public protectedRates;
    uint256[] public normalLimits;
    uint256[] public normalRates;

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    mapping(address => string) public meterNumberOf;
    mapping(address => Reading[]) private readings;

    Flag[] private flags;
    string[] private discoNames;
    mapping(bytes32 => DiscoStats) private discoStats;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event MeterRegistered(address indexed consumer, string meterNumber);
    event ReadingLocked(address indexed consumer, uint64 meterValue, uint64 takenAt, bytes32 photoHash);
    event BillFlagged(
        address indexed consumer,
        string disco,
        string area,
        uint256 billedUnits,
        uint256 fairUnits,
        uint256 overcharge
    );
    event TariffUpdated(bool protectedTable);

    // ---------------------------------------------------------------------
    // Setup
    // ---------------------------------------------------------------------

    constructor(bool _demoMode) {
        demoMode = _demoMode;
        owner = msg.sender;

        // SAMPLE protected tariff (used when units <= 200): Rs 10, Rs 14 per unit
        protectedLimits.push(100);
        protectedRates.push(1000);
        protectedLimits.push(200);
        protectedRates.push(1400);

        // SAMPLE normal tariff (used when units > 200): Rs 22 .. Rs 40 per unit
        normalLimits.push(100);
        normalRates.push(2200);
        normalLimits.push(200);
        normalRates.push(2800);
        normalLimits.push(300);
        normalRates.push(3300);
        normalLimits.push(400);
        normalRates.push(3700);
        normalLimits.push(type(uint256).max);
        normalRates.push(4000);
    }

    function setTariff(bool protectedTable, uint256[] calldata limits, uint256[] calldata rates) external {
        require(msg.sender == owner, "Only owner");
        require(limits.length == rates.length && limits.length > 0, "Bad tariff");
        for (uint256 i = 1; i < limits.length; i++) {
            require(limits[i] > limits[i - 1], "Limits must increase");
        }
        if (protectedTable) {
            protectedLimits = limits;
            protectedRates = rates;
        } else {
            normalLimits = limits;
            normalRates = rates;
        }
        emit TariffUpdated(protectedTable);
    }

    // ---------------------------------------------------------------------
    // Consumer actions
    // ---------------------------------------------------------------------

    /// @notice Register the meter number printed on your meter and your bill (once).
    function registerMeter(string calldata meterNumber) external {
        require(bytes(meterNumber).length > 0, "Meter number required");
        require(bytes(meterNumberOf[msg.sender]).length == 0, "Meter already registered");
        meterNumberOf[msg.sender] = meterNumber;
        emit MeterRegistered(msg.sender, meterNumber);
    }

    /// @notice Lock one meter reading. Signed by the consumer's own wallet.
    function addReading(uint64 meterValue, uint64 takenAt, bytes32 photoHash) external {
        _addReading(msg.sender, meterValue, takenAt, photoHash);
    }

    /// @notice Demo only: load many readings in one transaction.
    function addReadingsBatch(
        uint64[] calldata meterValues,
        uint64[] calldata takenAts,
        bytes32[] calldata photoHashes
    ) external {
        require(demoMode, "Batch loading is demo-only");
        require(
            meterValues.length == takenAts.length && takenAts.length == photoHashes.length,
            "Length mismatch"
        );
        for (uint256 i = 0; i < meterValues.length; i++) {
            _addReading(msg.sender, meterValues[i], takenAts[i], photoHashes[i]);
        }
    }

    function _addReading(address user, uint64 meterValue, uint64 takenAt, bytes32 photoHash) internal {
        require(bytes(meterNumberOf[user]).length > 0, "Register your meter first");
        require(photoHash != bytes32(0), "Photo hash required");
        require(takenAt <= block.timestamp + CLOCK_SKEW, "Reading is in the future");

        if (!demoMode) {
            // Anti-backdating: the photo must be locked right after it was taken.
            require(takenAt + MAX_CAPTURE_DELAY >= block.timestamp, "Photo must be locked right after capture");
        }

        Reading[] storage r = readings[user];
        if (r.length > 0) {
            Reading storage last = r[r.length - 1];
            require(takenAt > last.takenAt, "Readings must be in time order");
            require(meterValue >= last.meterValue, "Meter can't go backwards");
        }

        r.push(Reading({
            meterValue: meterValue,
            takenAt: takenAt,
            lockedAt: uint64(block.timestamp),
            photoHash: photoHash
        }));
        emit ReadingLocked(user, meterValue, takenAt, photoHash);
    }

    // ---------------------------------------------------------------------
    // Bill checking (the billing rules are public code)
    // ---------------------------------------------------------------------

    /// @notice Check a bill without saving anything.
    function previewBill(
        address user,
        uint64 cycleStart,
        uint64 billReadingDate,
        uint32 billedUnits
    ) public view returns (BillResult memory res) {
        require(billReadingDate > cycleStart, "Bill date must be after cycle start");
        require(isCovered(user, cycleStart), "No locked readings cover the cycle start");

        res.billedUnits = billedUnits;
        res.billingDays = (uint256(billReadingDate) - cycleStart) / 1 days;

        uint256 startValue = meterAt(user, cycleStart);

        // Fair cycle ends after 30 days (or earlier if the bill itself is shorter).
        uint64 fairEnd = cycleStart + uint64(BILLING_DAYS * 1 days);
        if (billReadingDate < fairEnd) fairEnd = billReadingDate;
        require(isCovered(user, fairEnd), "Lock a reading on or after day 30 first");
        res.fairUnits = meterAt(user, fairEnd) - startValue;

        if (isCovered(user, billReadingDate)) {
            res.actualKnown = true;
            res.actualUnits = meterAt(user, billReadingDate) - startValue;
        }

        res.lateReading = res.billingDays > BILLING_DAYS;
        res.unitMismatch = res.actualKnown && billedUnits > res.actualUnits + MISMATCH_TOLERANCE;
        res.lostProtected = res.fairUnits <= PROTECTED_LIMIT && billedUnits > PROTECTED_LIMIT;

        res.billedCost = billCost(billedUnits);

        // Units really used after day 30 belong to the next bill. Estimate their
        // cost at the first-tier rate of the consumer's fair category.
        uint256 realUnits = res.actualKnown ? res.actualUnits : billedUnits;
        uint256 movedUnits = realUnits > res.fairUnits ? realUnits - res.fairUnits : 0;
        uint256 nextRate = res.fairUnits <= PROTECTED_LIMIT ? protectedRates[0] : normalRates[0];
        res.fairCost = billCost(res.fairUnits) + movedUnits * nextRate;

        res.overcharge = res.billedCost > res.fairCost ? res.billedCost - res.fairCost : 0;
    }

    /// @notice Check a bill and, if it is wrong, record the flag publicly on-chain.
    function checkBill(
        string calldata disco,
        string calldata area,
        uint64 cycleStart,
        uint64 billReadingDate,
        uint32 billedUnits
    ) external returns (BillResult memory res) {
        require(bytes(disco).length > 0, "DISCO required");
        res = previewBill(msg.sender, cycleStart, billReadingDate, billedUnits);

        if (res.overcharge > 0 || res.unitMismatch) {
            // Filled field by field to avoid "stack too deep" in Remix's default compiler.
            Flag storage f = flags.push();
            f.consumer = msg.sender;
            f.meterNumber = meterNumberOf[msg.sender];
            f.disco = disco;
            f.area = area;
            f.cycleStart = cycleStart;
            f.billReadingDate = billReadingDate;
            f.billingDays = uint32(res.billingDays);
            f.billedUnits = billedUnits;
            f.fairUnits = uint32(res.fairUnits);
            f.actualUnits = uint32(res.actualUnits);
            f.overcharge = res.overcharge;
            f.flaggedAt = uint64(block.timestamp);

            bytes32 key = keccak256(bytes(disco));
            DiscoStats storage s = discoStats[key];
            if (!s.seen) {
                s.seen = true;
                discoNames.push(disco);
            }
            s.flagCount += 1;
            s.totalOvercharge += res.overcharge;

            emit BillFlagged(msg.sender, disco, area, billedUnits, res.fairUnits, res.overcharge);
        }
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Bill amount in paisa for a number of units (sample tariff).
    function billCost(uint256 units) public view returns (uint256) {
        if (units <= PROTECTED_LIMIT) return _tieredCost(units, protectedLimits, protectedRates);
        return _tieredCost(units, normalLimits, normalRates);
    }

    function _tieredCost(
        uint256 units,
        uint256[] storage limits,
        uint256[] storage rates
    ) internal view returns (uint256 total) {
        uint256 prev = 0;
        for (uint256 i = 0; i < limits.length && prev < units; i++) {
            uint256 upper = units < limits[i] ? units : limits[i];
            total += (upper - prev) * rates[i];
            prev = limits[i];
        }
    }

    /// @notice True if the consumer's locked readings span time t.
    function isCovered(address user, uint64 t) public view returns (bool) {
        Reading[] storage r = readings[user];
        if (r.length < 2) return false;
        return t >= r[0].takenAt && t <= r[r.length - 1].takenAt;
    }

    /// @notice Meter value at time t, interpolated between locked readings.
    function meterAt(address user, uint64 t) public view returns (uint256) {
        require(isCovered(user, t), "No locked readings cover this date");
        Reading[] storage r = readings[user];
        for (uint256 i = 0; i + 1 < r.length; i++) {
            if (t <= r[i + 1].takenAt) {
                uint256 dt = uint256(r[i + 1].takenAt) - r[i].takenAt;
                uint256 dv = uint256(r[i + 1].meterValue) - r[i].meterValue;
                return uint256(r[i].meterValue) + (dv * (uint256(t) - r[i].takenAt)) / dt;
            }
        }
        return r[r.length - 1].meterValue;
    }

    function getReadings(address user) external view returns (Reading[] memory) {
        return readings[user];
    }

    function getFlags() external view returns (Flag[] memory) {
        return flags;
    }

    function getDiscoStats()
        external
        view
        returns (string[] memory names, uint256[] memory flagCounts, uint256[] memory totalOvercharge)
    {
        uint256 n = discoNames.length;
        names = new string[](n);
        flagCounts = new uint256[](n);
        totalOvercharge = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            DiscoStats storage s = discoStats[keccak256(bytes(discoNames[i]))];
            names[i] = discoNames[i];
            flagCounts[i] = s.flagCount;
            totalOvercharge[i] = s.totalOvercharge;
        }
    }
}
