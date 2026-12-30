package com.example.loans.adapters;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.Executors;

/** A real HTTP server that answers like Catalog. */
public class CatalogStub implements AutoCloseable {

    public volatile int status = 200;
    public volatile String body = "";
    /** Wait before the headers, and between the headers and the body. */
    public volatile long delayMs = 0;
    public volatile long bodyDelayMs = 0;
    public volatile String lastPath;
    private final HttpServer server;

    public CatalogStub() {
        try {
            server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        server.setExecutor(Executors.newCachedThreadPool(run -> {
            Thread thread = new Thread(run);
            thread.setDaemon(true);
            return thread;
        }));
        server.createContext("/", exchange -> {
            lastPath = exchange.getRequestMethod() + " " + exchange.getRequestURI();
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            try (exchange; OutputStream out = exchange.getResponseBody()) {
                Thread.sleep(delayMs);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
                out.flush();
                Thread.sleep(bodyDelayMs);
                out.write(bytes);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        server.start();
    }

    /** What Catalog's BookResponse looks like, with the fields that we don't use. */
    public void hasBook(UUID id, String title, int copies) {
        status = 200;
        body = """
                {"id":"%s","title":"%s","author":"Jane Austen","isbn":"9780141439587","copies":%d}""".formatted(id, title, copies);
    }

    public String url() {
        return "http://localhost:" + server.getAddress().getPort();
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
