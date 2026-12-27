import ctypes

lib = ctypes.CDLL("native.so")
multiply_numbers = lib.multiply_numbers
