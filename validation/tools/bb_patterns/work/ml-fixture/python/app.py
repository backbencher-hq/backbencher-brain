class Animal:
    def speak(self):
        return "hi"

def used_fn():
    return 1

def dead_fn():
    return 2

if __name__ == "__main__":
    print(used_fn(), Animal().speak())
