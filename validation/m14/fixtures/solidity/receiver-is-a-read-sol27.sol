// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// A `member_expression` that sits in the OBJECT position of a claimed callee is
// the RECEIVER of that call, and the receiver is a real read. Suppressing it
// because its child is a callee drops the read corpus-wide.
contract ReceiverReads {
    struct Slot {
        bytes32 head;
        uint256 tail;
    }

    Slot internal slot;

    // `self.tail` is the OBJECT of the callee `self.tail.extract()`.
    // The inner member_expression is the receiver of `extract`, so it is a use of
    // `tail` — NOT part of the callee.
    function extractFrom(Slot storage self) internal pure returns (uint256) {
        return uint128(self.tail.extract());
    }

    // Deeper chain: `self.head` is the receiver of `toBytes`, which is the
    // receiver of the outer `unwrap`. Two nested callees, one real read.
    function chainFrom(Slot storage self) internal pure returns (bytes32) {
        return self.head.toBytes().unwrap();
    }

    // The callee itself is still suppressed: `slot.extract()` names `extract` as
    // a CALL, and must not also publish `uses -> extract`.
    function callOnly() internal view returns (uint256) {
        return uint128(slot.extract());
    }
}

// A tiny library so `extract`/`toBytes`/`unwrap` are in-file members and the
// member case is exercised without a project index.
library Extractors {
    function extract(uint128 self) internal pure returns (uint128) {
        return self;
    }
}
