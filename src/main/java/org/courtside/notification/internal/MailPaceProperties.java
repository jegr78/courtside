package org.courtside.notification.internal;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

// The outbox passes every five seconds, so a faster pace than 720 an hour would not be kept.
@Validated
@ConfigurationProperties("courtside.mail-pace")
record MailPaceProperties(@Min(1) @Max(720) Integer maxPerHour) {
}
