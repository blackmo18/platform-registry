package com.example.loans.adapters.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.loans.adapters.CatalogStub;
import com.example.loans.application.port.BookCatalog;
import com.example.loans.domain.Book;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.client.RestClient;

/** The adapter as the app wires it, against a real server with Catalog's format. */
class CatalogClientTest {

    private static final UUID ID = UUID.randomUUID();
    private final CatalogStub server = new CatalogStub();
    private final BookCatalog catalog = new LoansConfig().bookCatalog(RestClient.builder(), server.url(), Duration.ofMillis(300));

    @AfterEach
    void stop() {
        server.close();
    }

    private void unavailable() {
        assertThatThrownBy(() -> catalog.find(ID)).isInstanceOf(BookCatalog.CatalogUnavailable.class);
    }

    @Test
    void readsTheThreeFieldsWeUse() {
        server.hasBook(ID, "Emma", 3);
        assertThat(catalog.find(ID)).contains(new Book(ID, "Emma", 3));
        assertThat(server.lastPath).isEqualTo("GET /books/" + ID);
    }

    @Test
    void a404IsNoBook() {
        server.status = 404;
        server.body = "{\"status\":404,\"error\":\"Not Found\"}";
        assertThat(catalog.find(ID)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 429, 500, 503})
    void anyOtherErrorIsNoAnswer(int status) {
        server.status = status;
        unavailable();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "null", "not json", "{\"id\":null}", "{\"title\":\"Emma\",\"copies\":3}"})
    void anAnswerWeCantUseIsNoAnswer(String body) {
        server.body = body;
        unavailable();
    }

    @Test
    void stopsWaitingForASlowCatalog() {
        server.hasBook(ID, "Emma", 3);
        server.delayMs = 3000;
        long start = System.nanoTime();
        unavailable();
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(2));
    }

    @Test
    void stopsWaitingForASlowBodyToo() {
        server.hasBook(ID, "Emma", 3);
        server.bodyDelayMs = 3000;
        long start = System.nanoTime();
        unavailable();
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(2));
    }

    @Test
    void aClosedPortIsNoAnswer() {
        server.close();
        unavailable();
    }
}
