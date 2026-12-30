import requests

# A PYTHON client hitting the JS Express route /api/items: a genuine cross-language
# request -> handler link. It must NOT also pair with the JavaScript CLIENT below, which
# is what the JA-B05 receiver broadening once produced (a client call treated as a route
# definition).
def go_items():
    return requests.get('/api/items')

# Framework route files (Next.js app-router route.ts, SvelteKit +server.ts): a Python client
# reaching them is the cross-language contract; a TS client to a TS route is same-family and
# is the ordinary resolver's business, not a bridge link.
def go_next_users():
    return requests.get('/api/next/users')

def go_svelte_user():
    return requests.get('/api/svelte/users/7')
