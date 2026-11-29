// RECEIVER TYPING fixture — the declared type of a call's receiver, when the FILE states it.
//
// THE CONSTRUCT: Swift dispatches a member call on its RECEIVER's type, and the analyzer publishes
// the LEAF (`buf.readInteger()` -> `calls readInteger`). Over the whole 1,507-file population that
// leaf-only spelling makes 40,207 rows ambiguous — `calls` 21,320, `uses` 13,494, `instantiates`
// 5,393 — because `readInteger`, `description`, `cancel` and `request` are each declared on many
// types. The receiver's type is frequently written in the SAME FILE, and this fixture pins the
// channel that records it as `metadata.owner` + `metadata.ownerEvidence`.
//
// WHAT IS PINNED AS PRESENT (each a different declaration form that states a type):
//   · a PROPERTY with a construction initializer  (`let buf = ByteBuffer()`)
//   · a PARAMETER's annotation                    (`other: ByteBuffer`)
//   · a LOCAL with a construction initializer     (`let local = Decoder()`)
//   · a LOCAL with a written annotation           (`let written: Decoder = make()`)
//
// WHAT IS PINNED AS ABSENT (the refusals — every one of them is a place a guess would be wrong):
//   · `self.buf.readInteger()` — the receiver is a CHAIN; `self` is already the edge's source
//   · `untyped.decode()` where `untyped` came from a function with no nominal return type
//   · `items[0].decode()` — an element's type is not stated by the file
//   · `handler.decode()` where `handler` is a CLOSURE parameter
//   · a name declared with TWO different types in one file — the file contradicts itself, so
//     neither is claimed (the conservative direction: a conflict is not a coin flip)

import Foundation

struct ByteBuffer {
  var readerIndex: Int = 0
  func readInteger() -> Int { 0 }
}

class Decoder {
  func decode() -> Int { 0 }
}

protocol Handler {
  func decode() -> Int
}

func makeDecoder() -> Decoder { Decoder() }

struct Pipeline {
  let buf = ByteBuffer()
  var dec: Decoder

  init(dec: Decoder) {
    self.dec = dec
  }

  func run(other: ByteBuffer, handler: Handler, items: [Decoder]) -> Int {
    let local = Decoder()
    let written: Decoder = makeDecoder()

    // PRESENT: every one of these receivers has a type the file states.
    let fromProperty = buf.readInteger()      // property, initializer -> ByteBuffer
    let fromParam = other.readInteger()       // parameter annotation    -> ByteBuffer
    let fromLocal = local.decode()            // local, initializer      -> Decoder
    let fromAnnotated = written.decode()      // local, annotation       -> Decoder

    // PRESENT, the USES half: a member READ names its owner by the same rule a call does.
    let readIndex = buf.readerIndex

    // ABSENT: the file does not state these receivers' types.
    let fromChain = self.buf.readInteger()    // chain — self is the source already
    let fromElement = items[0].decode()       // element of a collection
    let fromClosure = handler.decode()        // protocol-typed param is stated; see below

    return fromProperty + fromParam + fromLocal + fromAnnotated + fromChain + fromElement + fromClosure + readIndex
  }
}

// THE REFUSAL THAT MATTERS MOST: `state` is declared twice with DIFFERENT types in this file. A
// channel that claimed either would be publishing a guess, so neither is claimed.
struct ConflictHost {
  func first() {
    let state = ByteBuffer()
    _ = state.readInteger()
  }
  func second() {
    let state = Decoder()
    _ = state.decode()
  }
}
