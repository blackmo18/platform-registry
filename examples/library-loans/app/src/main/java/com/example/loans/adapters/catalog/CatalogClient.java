package com.example.loans.adapters.catalog;

import com.example.loans.application.port.BookCatalog;
import com.example.loans.domain.Book;
import java.util.Optional;
import java.util.UUID;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** The only code that knows Catalog's address, JSON and status codes. */
public class CatalogClient implements BookCatalog {

    /** The fields of Catalog's Book that we use. */
    private record CatalogBook(UUID id, String title, Integer copies) {}

    private final RestClient http;

    /** @param http has Catalog's base URL and a timeout */
    public CatalogClient(RestClient http) {
        this.http = http;
    }

    @Override
    public Optional<Book> find(UUID bookId) {
        CatalogBook book;
        try {
            book = http.get().uri("/books/{id}", bookId).retrieve().body(CatalogBook.class);
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        } catch (RestClientException e) {
            throw new CatalogUnavailable("Catalog gave no usable answer", e);
        }
        if (book == null || book.id() == null || book.title() == null || book.copies() == null) {
            throw new CatalogUnavailable("Catalog's answer has no id, title or copies", null);
        }
        return Optional.of(new Book(book.id(), book.title(), book.copies()));
    }
}
