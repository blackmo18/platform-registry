package find;

public class StudentRepository {
    private final Db db;

    public List<Student> search(LookupPlan plan) throws DbException {
        return db.search(plan);
    }

    List<Student> byName(String name) {
        return search(new LookupPlan(name));
    }
}
