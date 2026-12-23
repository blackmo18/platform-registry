from app.db import run

LIMIT = 50


class StudentRepository:
    def search(self, plan):
        return run(plan)


async def shape_response(rows):
    return StudentRepository().search(rows)
