class Worker
  def perform
    42
  end
end

def used_method
  1
end

def dead_method
  2
end

puts used_method
puts Worker.new.perform
