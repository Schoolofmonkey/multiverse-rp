package com.multiverserp.companion;

import java.net.URI;
import java.util.Locale;

final class ServerAddress {
    private static final String LAN_HOST = "";
    private static final int GALLERY_PORT = 5003;

    static final class CleartextNotAllowed extends IllegalArgumentException { }

    private final URI frontend;

    private ServerAddress(URI frontend) {
        this.frontend = frontend;
    }

    static ServerAddress parse(String value) {
        final URI url = webUri(value == null ? "" : value.trim());
        if (url == null || url.getRawQuery() != null || url.getRawFragment() != null) {
            throw new IllegalArgumentException();
        }
        String scheme = url.getScheme().toLowerCase(Locale.ROOT);
        String host = url.getHost().toLowerCase(Locale.ROOT);
        if (scheme.equals("http") && !host.equals(LAN_HOST)) throw new CleartextNotAllowed();
        if (host.contains(":") && !host.startsWith("[")) host = "[" + host + "]";
        int port = effectivePort(url);
        String authority = host + (port == defaultPort(scheme) ? "" : ":" + port);
        String path = url.getRawPath().isEmpty() ? "/" : url.getRawPath();
        return new ServerAddress(URI.create(scheme + "://" + authority + path).normalize());
    }

    static URI webUri(String value) {
        if (value == null) return null;
        try {
            URI url = URI.create(value);
            String scheme = url.getScheme();
            if (!("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
                    || url.getHost() == null || url.getRawUserInfo() != null
                    || url.getPort() == 0 || url.getPort() > 65535) return null;
            return url;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static int effectivePort(URI url) {
        return url.getPort() == -1 ? defaultPort(url.getScheme()) : url.getPort();
    }

    private static int defaultPort(String scheme) {
        return "https".equalsIgnoreCase(scheme) ? 443 : 80;
    }

    String url() {
        return frontend.toASCIIString();
    }

    boolean permitsPage(String value) {
        URI url = webUri(value);
        return sameProtocolAndHost(url) && effectivePort(url) == effectivePort(frontend);
    }

    boolean permitsDownload(String value) {
        URI url = webUri(value);
        return sameProtocolAndHost(url)
                && (effectivePort(url) == effectivePort(frontend) || effectivePort(url) == GALLERY_PORT);
    }

    boolean isBackupDownload(String value) {
        URI url = webUri(value);
        return sameProtocolAndHost(url) && effectivePort(url) == GALLERY_PORT
                && url.getRawQuery() == null && url.getRawFragment() == null
                && url.getRawPath().matches("/api/backup/download/[A-Za-z0-9_-]{20,128}");
    }

    private boolean sameProtocolAndHost(URI url) {
        return url != null && frontend.getScheme().equalsIgnoreCase(url.getScheme())
                && frontend.getHost().equalsIgnoreCase(url.getHost());
    }
}
