# frozen_string_literal: true

# THE INSTANCE-VARIABLE RECEIVER, OWNED BY ITS CLASS'S OWN SINGLE ASSIGNMENT.
#
# `@client = Net::HTTP.new(...)` in `initialize`, then `@client.get` in a dozen methods: the CALL site
# names no type, but the CLASS does — once. MEASURED before the rule: 601 calls over the admitted
# corpus take an instance-variable receiver whose ivar has exactly one `Const.new` assignment in its
# class (`.tmp-rb/probe23.ts`).
#
# THE SCOPE IS THE CLASS, and the refusals are what keep a proven owner from being a guess:
#   · `@conn` is assigned TWICE (`Twice#reset` nulls it), so no single line describes the type — and a
#     `nil` assignment counts as an assignment that proves nothing while still making the name ambiguous;
#   · `@shared` is assigned under TWO different classes in this file, and each class proves its OWN
#     type: an ivar belongs to the object, and the object is that class's instance, so the same NAME in
#     two classes is two different members — not a collision that forces a refusal;
#   · `@ghost` is only ever READ (a framework or a parent class sets it): no assignment, no owner.
class Client
  def initialize
    @http = Net::HTTP.new("example.org", 443)
  end

  def get
    @http.get("/")
  end
end

class ClientTwo
  def initialize
    @shared = Cache.new
  end

  def read
    @shared.fetch
  end
end

class Sibling
  def initialize
    @shared = Queue.new
  end

  def push
    @shared.enqueue
  end

  def ghost_reader
    @ghost.read
  end
end

class Twice
  def initialize
    @conn = Cable.new
  end

  def reset
    @conn = nil
  end

  def write
    @conn.write
  end
end
