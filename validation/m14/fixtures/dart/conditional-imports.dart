// CONDITIONAL DIRECTIVES — one statement, SEVERAL specifiers.
//
// `import 's.dart' if (dart.library.io) 'io.dart' if (dart.library.html)
// 'html.dart';` names a different dependency per configuration. The analyzer
// read the FIRST string literal and published ONE edge, dropping every
// alternative — so the dependency graph of a web/mobile package was wrong on
// exactly the files that use the feature (27 of them in flutter/packages; 0 in
// ProxiCall). Both import and export carry the form; the grammar puts the
// default specifier in a direct `uri` child of `configurable_uri` and each
// alternative in a `configuration_uri > uri` child.
//
// This fixture names packages the checkout does not declare, so every edge
// keeps its SPECIFIER (plus the external claim) rather than a path; that is the
// honest form here and it makes the three alternatives distinguishable.
import 'package:probe/stub.dart'
    if (dart.library.io) 'package:probe/io.dart'
    if (dart.library.html) 'package:probe/html.dart';

export 'package:probe/a.dart' if (dart.library.io) 'package:probe/b.dart' show X;

class Conditional {}
