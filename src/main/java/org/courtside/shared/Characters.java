package org.courtside.shared;

public final class Characters {

    private Characters() {
    }

    /** Counts what the API document, the validator and PostgreSQL call a character, so an emoji is one. */
    public static int countOf(String text) {
        return text.codePointCount(0, text.length());
    }
}
