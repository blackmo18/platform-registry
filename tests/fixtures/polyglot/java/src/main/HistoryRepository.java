package find;

/** saveHistory keeps one row per event. */
public interface HistoryRepository extends JpaRepository<Entry, UUID> {
    default int twice(Entry e) {
        return saveHistory(e.id(), e.change());
    }

    @Query("insert into history values (:id, :change) on conflict do nothing")
    int saveHistory(@Param("id") UUID id,
                    @Param("change") String change);

    Optional<Entry> findByIsbn(String isbn) throws DataException;
}
