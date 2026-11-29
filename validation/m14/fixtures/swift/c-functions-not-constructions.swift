// C LIBRARY FUNCTIONS ARE NOT CONSTRUCTIONS — fixture for the `instantiates` fabrication.
//
// THE DEFECT THIS PINS: the capitalized-call construction rule publishes `instantiates` for
// ANY bare capitalized call. That is right for `User(...)` and wrong for `NSLog(...)` —
// measured on --repo=alamofire's unresolved `instantiates`: 50 of 194 rows (65 distinct
// targets) name a C FUNCTION, and every one was published as a construction the source does
// not contain. The families, all corpus-verified:
//
//     NSLog 44 · NSTemporaryDirectory 5 · CACurrentMediaTime 1        (Foundation/QuartzCore)
//     SecTrust*/SecPolicy*/SecCertificate* 29                          (Security.framework)
//     SCNetworkReachability* 7                                         (SystemConfiguration)
//     CFWriteStream* 1 · UTTypeCopy*/UTTypeCreate* 4                   (CoreFoundation/UTType)
//
// `SecTrustSetPolicies(type, policy)` is a CALL — Source/Features/ServerTrustEvaluation.swift:532
// writes exactly that. It is not a construction with an inferred type.
//
// THE RULE IS THE FUNCTION-SHAPED NAME, NOT A VOCABULARY. A C API's name is
// `Prefix + Verb + Noun` in UpperCamel with the family prefix glued on (`SecTrust` +
// `SetPolicies`). A Swift TYPE in the same namespace is the PREFIX ALONE (`SecTrust`,
// `SecPolicy`, `UTType`) with no verb after it. So the test is: family prefix FOLLOWED BY a
// capitalized word. The `SecTrust(...)` row below is the control — it MUST keep its
// `instantiates` edge, because that name is type-shaped and the construction is real.

import Foundation
import Security
import SystemConfiguration

func securityCalls() {
  // THE FABRICATIONS — each is a C function call, none is a type.
  let policies = SecPolicyCreateSSL(true, nil)          // Security.framework
  _ = SecTrustSetPolicies(nil, policies)                // Security.framework
  _ = SecTrustEvaluateWithError(nil, nil)               // Security.framework
  _ = SecCertificateCreateWithData(nil, nil)            // Security.framework
  _ = SCNetworkReachabilityCreateWithName(nil, "x")     // SystemConfiguration
  _ = CFWriteStreamSetDispatchQueue(nil, nil)           // CoreFoundation
  _ = UTTypeCopyPreferredTagWithClass(nil, nil)         // UniformTypeIdentifiers
  NSLog("not a construction")                           // Foundation
  _ = NSTemporaryDirectory()                            // Foundation
  _ = CACurrentMediaTime()                              // QuartzCore
}

// THE CONTROLS — type-shaped names in the SAME families, whose constructions ARE real and
// whose `instantiates` rows must survive the fix untouched.
func typeControls() {
  let encoder = JSONEncoder()
  let session = URLSession(configuration: .default)
  let formatter = DateFormatter()
  let pointer = UnsafeRawPointer(bitPattern: 1)
  _ = [encoder, session, formatter, pointer]
}

// THE NESTED CONTROL — `SecTrust` with NO verb after the prefix is a TYPE in this namespace,
// so `SecTrust(...)` must still be a construction. This is the row that stops the guard from
// degenerating into "filter every name beginning with Sec".
func typeShapedPrefix() {
  _ = SecTrustCreateWithCertificates(nil, nil, nil)
}
