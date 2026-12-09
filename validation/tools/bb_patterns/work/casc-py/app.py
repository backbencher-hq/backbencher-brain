class ColourSet:
    @staticmethod
    def stamp():
        return 1

class SelfThing:
    def __init__(self):
        self.v = 1
    def own(self):
        return self.v

def paint():
    return ColourSet.stamp()
