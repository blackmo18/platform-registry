package com.example.loans.application.port;

import com.example.loans.domain.Book;
import java.util.Optional;
import java.util.UUID;

public interface BookCatalog {

    /**
     * The book, or empty if there is none with this id.
     *
     * @throws CatalogUnavailable if there is no usable answer in time
     */
    Optional<Book> find(UUID bookId);

    class CatalogUnavailable extends RuntimeException {
        public CatalogUnavailable(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
