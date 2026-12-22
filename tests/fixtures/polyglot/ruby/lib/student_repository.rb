class StudentRepository
  def search(plan)
    @db.search(plan)
  end

  def exists?(id)
    !search(id).empty?
  end
end
