def compute_total(items):
    return sum(items)


class AccountService:
    def handle_request(self, account_id):
        return f"account:{account_id}"


ONLY_PYTHON = True


def shared():
    return "py"
