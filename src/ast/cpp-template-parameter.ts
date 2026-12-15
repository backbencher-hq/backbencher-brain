/**
 * CPP: A TEMPLATE PARAMETER IS NOT AN EXTERNAL SYMBOL -- IT IS DECLARED AT A TEMPLATE HEAD, WHICH
 * THE STORE DOES NOT MODEL.
 *
 * ## Why cpp is NOT the same shape as C
 *
 * C's GAP is a corpus boundary: nothing the store declares answers any row, and the targets are libc
 * and vendored libraries. cpp's GAP looks identical to the decisive join (0 of 2,954 present, control
 * 2,329 of 5,824) but its TOP TARGETS are `Char` 135, `OutputIt` 120 and `FormatContext` 59 --
 * fmt's own template parameters, not external symbols.
 *
 * Verified at source: `template <typename Char>` appears in 29 chrono.h template heads, 21 compile.h,
 * 7 color.h, and across the rest of the tree. `brain_symbol` has no template_parameter symbol_type at
 * all, so a template parameter is not merely unrecorded for this row -- the store has no model for it.
 *
 * ## The defect this prevents
 *
 * A C-style "absent from the store therefore external" vocabulary would have claimed all 881 and been
 * wrong, asserting that fmt depends on a package that does not exist. That is the same class as the
 * 1,203 vendored rows the C pass got wrong on its first attempt. Absence is evidence of nothing.
 *
 * ## The derivation
 *
 * Derived from the CORPUS, because the fact lives only there: template heads scanned across 74 .h/.cc
 * files yield 242 parameter names.
 *
 * MEASURED against the GAP: 881 of 2,954 rows (29.8%) name a template parameter. They get a NAMED
 * disposition, not a guess and not an external claim.
 *
 * The remaining 2,073 are stdlib/POSIX/type_traits intrinsics and stay in GAP: they need their own
 * vocabulary and their own ruling, and mixing them in here would make this pass's number unreadable.
 *
 * RE-DERIVE when the corpus changes; do not hand-edit.
 */
export const CPP_TEMPLATE_PARAMETER_NAMES: ReadonlySet<string> = new Set<string>([
  "A",
  "ARG_INDEX",
  "ActionT",
  "Alloc",
  "Allocator",
  "AnyType",
  "Arg",
  "ArgContext",
  "ArgType",
  "Args",
  "ArgsTuple",
  "ArgumentTuple",
  "B",
  "B1",
  "B2",
  "BITS",
  "Base",
  "BitRef",
  "Buf",
  "BufType",
  "Buffer",
  "C",
  "Callable",
  "Callback",
  "Catch",
  "Char",
  "CharType",
  "Class",
  "CodeUnit",
  "Comparator",
  "CompiledFormat",
  "Container",
  "ContainerMatcher",
  "Context",
  "ContiguousRange",
  "D",
  "DYNAMIC_NAMES",
  "DecimalFP",
  "Deleter",
  "Derived",
  "DistanceMatcher",
  "Duration",
  "E",
  "END_POS",
  "Element",
  "ElementIter",
  "ElementPointer",
  "Enable",
  "Enabled",
  "Enum",
  "Err",
  "ExceptionMatcher",
  "F",
  "Facet",
  "Factory",
  "FieldMatcher",
  "FieldType",
  "First",
  "FirstMatcher",
  "Float",
  "FloatType",
  "FormatContext",
  "Formatter",
  "ForwardIterator",
  "From",
  "FromPeriod",
  "FromRep",
  "Func",
  "Function",
  "FunctionImpl",
  "Functor",
  "G",
  "GetArg",
  "Grouping",
  "Handler",
  "Head_",
  "I",
  "I1",
  "I2",
  "ID",
  "INTEGRAL",
  "IS_CONSTEXPR",
  "IS_SIGNED",
  "Idx",
  "Ignore",
  "Impl",
  "IncrementT",
  "Inner",
  "InnerAction",
  "InnerMatcher",
  "InputIt",
  "InputIter",
  "Int",
  "Integer",
  "It",
  "Item",
  "Item1",
  "Item2",
  "Iter",
  "Iterator",
  "K",
  "L",
  "Lhs",
  "LhsContainer",
  "Locale",
  "M",
  "MatcheeStringType",
  "MatcherTuple",
  "MaxSize",
  "MessageMatcher",
  "MethodPtr",
  "Mock",
  "MockClass",
  "MockType",
  "N",
  "NEXT_ID",
  "NUM_ARGS",
  "NUM_NAMED_ARGS",
  "NameGenerator",
  "Op",
  "Optional",
  "OtherOperand",
  "Out",
  "OutChar",
  "OutIter",
  "Output",
  "OutputIt",
  "P",
  "P1",
  "POS",
  "PairType",
  "ParamType",
  "ParseContext",
  "PathChar",
  "Pattern",
  "Period",
  "Pointer",
  "PointerType",
  "Pred",
  "Predicate",
  "Printer",
  "PropagateOnMove",
  "Property",
  "PropertyMatcher",
  "PropertyType",
  "Provided",
  "Ptr",
  "Q",
  "R",
  "R_",
  "Range",
  "RawContainer",
  "RawType",
  "Rep",
  "Repr",
  "ResType",
  "Result",
  "Rhs",
  "RhsContainer",
  "S",
  "SIZE",
  "ScanContext",
  "Second",
  "SecondMatcher",
  "Sentinel",
  "Sig",
  "Size",
  "SizeMatcher",
  "Str",
  "StreamBuf",
  "String",
  "StringType",
  "Struct",
  "StructSize",
  "Super",
  "T",
  "T1",
  "T2",
  "T3",
  "T4",
  "T5",
  "TArg1",
  "TArg2",
  "Tag",
  "Target",
  "TestCase",
  "TestClass",
  "TestSel",
  "TestSuite",
  "Tests",
  "ThisI",
  "Time",
  "To",
  "ToPrint",
  "Traits",
  "Tup",
  "Tuple",
  "Tuple1",
  "Tuple2",
  "Tuple2Matcher",
  "TupleMatcher",
  "Type",
  "Types",
  "U",
  "UInt",
  "UIntPtr",
  "UseLocale",
  "V",
  "Value",
  "ValueMatcher",
  "ValueTuple",
  "Variant",
  "Visitor",
  "WChar",
  "_",
  "arg_type",
  "args_type",
  "check",
  "decltype",
  "doublish",
  "fd",
  "fd_",
  "function_type",
  "gtest_TypeParam_",
  "index",
  "is_iec559",
  "k",
  "kDefaultConstructible",
  "kRemainingSize",
  "kSize",
  "long",
  "max_string_length",
  "num_bits",
  "p1_type",
  "pk_type",
  "plus_one",
  "return_type",
  "size",
  "sizeofT",
  "std",
  "uncaptured_fd_",
  "width",
])

export const CPP_TEMPLATE_PARAMETER_POLICY = "declined-template-parameter-no-store-symbol"

export interface CppTemplateParameterResult {
  scanned: number
  disposed: number
  notTemplateParameter: number
}

/**
 * Give a GAP row the template-parameter disposition when its target names one.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyCppTemplateParameterDisposition(
  rawDb: any,
  projectId: string,
): CppTemplateParameterResult {
  const out: CppTemplateParameterResult = { scanned: 0, disposed: 0, notTemplateParameter: 0 }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ? AND lower(COALESCE(sf.language,'')) = 'cpp'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.externalReason') IS NULL
          AND r.target_external IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; leaf: string }>

  const dispose = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', 'the-target-is-a-template-parameter-declared-at-a-template-head-which-brain_symbol-does-not-model',
              '$.refusalModule', 'cpp-template-parameter.ts')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const leaf = String(r.leaf).split('.').pop() ?? ''
    if (!CPP_TEMPLATE_PARAMETER_NAMES.has(leaf)) { out.notTemplateParameter++; continue }
    const ok = dispose.run(CPP_TEMPLATE_PARAMETER_POLICY, r.id, projectId)
    if (Number(ok?.changes ?? 0) > 0) out.disposed++
  }
  return out
}
