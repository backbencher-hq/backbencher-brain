import requests

# A PYTHON client hitting the JS Express route /api/items: a genuine cross-language
# request -> handler link. It must NOT also pair with the JavaScript CLIENT below, which
# is what the JA-B05 receiver broadening once produced (a client call treated as a route
# definition).
def go_items():
    return requests.get('/api/items')
