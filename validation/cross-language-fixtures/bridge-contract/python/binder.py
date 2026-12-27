# Python ctypes binder: `lib = ctypes.CDLL("native.so")` binds the library, and
# `add_numbers = lib.add_numbers` names the native symbol the C fixture declares.
# Produces one `ffi`/`binds` fact keyed on the ABI name `add_numbers`.
import ctypes

lib = ctypes.CDLL("native.so")
add_numbers = lib.add_numbers
