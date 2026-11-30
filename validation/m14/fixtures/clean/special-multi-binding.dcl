definition module SpecialMultiBinding

// A `special` member can bind SEVERAL parameters at once, and the grammar then lists the variables, the
// `=`s and the TYPES as plain children of the BLOCK — the `special_member` wrapper holds no `type` field.
// Read through the field, this block published NOTHING (66 `special_type` references on
// clean-stdlib/StdOverloadedList.dcl alone); read through the member's first child, only the first
// binding's type survived. The block is walked as ONE type expression.
//
// The OWNER is the signature the block specialises, never the module.
Avg :: !.(l e) -> e | List l e & IncDec e
	special
		l=[],e=Int; l=[],e=Real;
		l=[!],e=Int

// A single-binding member keeps the field shape and must keep working.
Single :: a -> a | Eq a
	special a=Char
