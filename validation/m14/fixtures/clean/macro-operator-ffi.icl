definition module MacroOperatorFFI

// A DECLARED operator applied in an expression is a CALL (65 corpus sites, none emitted before).
(<+>) infixl 6 :: Int Int -> Int
(<+>) a b = a + b

// A MACRO mentioned as a VALUE is a REFERENCE (583 declarations, ~1,812 mentions corpus-wide).
Mac :== 3

// Clean's FFI export form has NO `::` clause (`foreign export shouldShow`): it marks the function as
// part of the C API and names the SAME entity the signature below declares.
foreign export exported

f :: Int -> Int
f x = x <+> 1

h :: Int -> Int
h n = n + Mac

exported :: Int -> Int
exported x = x
