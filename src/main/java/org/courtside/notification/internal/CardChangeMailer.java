package org.courtside.notification.internal;

import lombok.RequiredArgsConstructor;
import org.courtside.config.ClubIdentity;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.courtside.notification.MessageKind;
import org.courtside.shared.BookingAnnouncement;
import org.courtside.shared.BookingAnnouncer;
import org.courtside.shared.BookingCorrected;
import org.courtside.shared.SeriesCorrected;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.SequencedMap;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Collectors;

@Component
@RequiredArgsConstructor
class CardChangeMailer implements MessageComposer {

    private final BookingAnnouncer bookings;
    private final BookingAudience audience;
    private final UserAccountRepository accounts;
    private final ClubIdentity club;
    private final MailTemplates templates;
    private final InstanceLinks links;
    private final BookingWording wording;
    private final MessageOutbox outbox;

    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT, fallbackExecution = true)
    void on(BookingCorrected corrected) {
        if (corrected.changedFields().contains("card")) {
            announce(List.of(corrected.bookingId()), corrected.correctedByAccountId());
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT, fallbackExecution = true)
    void on(SeriesCorrected corrected) {
        announce(corrected.cardChangedBookingIds(), corrected.correctedByAccountId());
    }

    private void announce(List<UUID> bookingIds, UUID correctedBy) {
        if (bookingIds.isEmpty()) {
            return;
        }
        SequencedMap<UUID, BookingAnnouncement> affected = bookings.describeAll(bookingIds);
        if (affected.isEmpty() || correctedBy.equals(affected.firstEntry().getValue().bookedByAccountId())) {
            return;
        }
        Map<String, String> parameters = Map.of(
                QueuedMessage.BOOKING, affected.firstEntry().getKey().toString(),
                QueuedMessage.BOOKINGS, affected.keySet().stream().map(UUID::toString).collect(Collectors.joining(",")));
        audience.of(affected.firstEntry().getValue()).stream()
                .filter(account -> !account.getId().equals(correctedBy))
                .forEach(account -> outbox.queue(account.getId(), MessageKind.BOOKING_CARD_CHANGED_BY_CLUB, parameters));
    }

    @Override
    public Set<MessageKind> kinds() {
        return Set.of(MessageKind.BOOKING_CARD_CHANGED_BY_CLUB);
    }

    @Override
    public void compose(QueuedMessage message, Consumer<OutgoingMail> handOver) {
        BookingAnnouncement booking = AnnouncedBooking.current(bookings, message.booking());
        UserAccount account = MessageRecipient.required(accounts, message.accountId());
        Locale locale = MessageLanguage.of(account.getLocale(), club.defaultLocale());
        Map<String, String> values = new HashMap<>(wording.of(booking, locale));
        values.put("firstName", account.getPerson().getFirstName());
        values.put("count", String.valueOf(message.bookings().size()));
        values.put(InstanceLinks.PLACEHOLDER, links.of(message));
        String key = message.kind().templateKey();
        handOver.accept(new OutgoingMail(account.getPerson().getEmail(),
                templates.render(key + ".subject", locale, values),
                templates.render(key + ".body", locale, values)));
    }
}
