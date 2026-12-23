"""Assets register themselves here: @asset('forager', 'units')."""
ASSETS = {}


def asset(name, group):
    def deco(fn):
        ASSETS[name] = (group, fn)
        return fn
    return deco
