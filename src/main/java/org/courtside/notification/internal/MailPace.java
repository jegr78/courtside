package org.courtside.notification.internal;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Optional;

@Component
class MailPace {

    private static final long HOUR_MILLIS = Duration.ofHours(1).toMillis();

    private final Duration interval;

    MailPace(MailPaceProperties properties) {
        Integer maxPerHour = properties.maxPerHour();
        this.interval = maxPerHour == null ? null : Duration.ofMillis(Math.ceilDiv(HOUR_MILLIS, maxPerHour));
    }

    /** The least time between two handovers, or empty when the relay takes mail as fast as it comes. */
    Optional<Duration> interval() {
        return Optional.ofNullable(interval);
    }
}
