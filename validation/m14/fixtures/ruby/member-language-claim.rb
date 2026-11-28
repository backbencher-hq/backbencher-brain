# frozen_string_literal: true

# MEMBER-LEVEL LANGUAGE CITATION — the same closed lists, applied to `calls` and `overrides`.
#
# MEASURED before it existed (`validation/m14/measurements/ruby-arm-2026-11-29-wave2.log`): `calls`
# carried 27,521 unresolved rows and `overrides` 1,756, and a large share of both named a member of a
# class the INTERPRETER defines — `File.expand_path` 121, `Time.now`, `JSON.parse`, `StandardError#to_s`
# — i.e. the same defect RUBY-D8 fixed for `instantiates`, one channel over.
#
# WHAT IS CLAIMED, AND WHAT IS NOT. The claim is a statement about the OWNER: "the receiver this call
# names is a class the language ships", and the closed lists (`RUBY_CORE_CLASSES`, `RUBY_STDLIB_CLASSES`)
# are the falsifier. It is emitted ONLY when the source SPELLED a constant receiver — `obj.size` names
# no type at all and gets no owner and no citation. `strict-absent` keeps a project declaration
# winning, and the decoys below are the point: `Helper.parse` is a project class (no citation) and
# `Vendor::Client.call` is a gem path (no citation, no claim).
class Helper
  def self.parse(text)
    text
  end
end

class MyError < StandardError
  def to_s
    "boom"
  end
end

class Secretive < Vendor::Client
  def call
    super
  end
end

def touch(path)
  File.expand_path(path)
  Time.now
  Helper.parse(path)
  Vendor::Client.call
  path.size
end
