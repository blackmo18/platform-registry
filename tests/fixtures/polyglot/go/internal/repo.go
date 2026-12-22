package internal

type Repo struct{ db *DB }

func New(db *DB) *Repo { return &Repo{db: db} }

func (r *Repo) Search(plan Plan) ([]Row, error) {
	return r.db.Search(plan)
}
