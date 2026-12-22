namespace Find;

public class StudentRepository
{
    public async Task<List<Student>> Search(LookupPlan plan)
    {
        return await db.Search(plan);
    }
}
