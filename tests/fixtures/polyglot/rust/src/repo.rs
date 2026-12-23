pub struct Repo {
    db: Db,
}

impl Repo {
    pub(crate) async fn search<T: Into<Plan>>(&self, plan: T) -> Vec<Row> {
        self.db.search(plan.into()).await
    }
}
