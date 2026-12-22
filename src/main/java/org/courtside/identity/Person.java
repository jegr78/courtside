package org.courtside.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.util.Locale;
import java.util.UUID;

@Entity
@Table(name = "person")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class Person {

    @Id
    private UUID id;

    @Column(name = "first_name", nullable = false)
    private String firstName;

    @Column(name = "last_name", nullable = false)
    private String lastName;

    @Column(nullable = false)
    private String email;

    public Person(String firstName, String lastName, String email) {
        this.id = UUID.randomUUID();
        this.firstName = firstName;
        this.lastName = lastName;
        this.email = email;
    }

    public void rename(String firstName, String lastName) {
        this.firstName = firstName;
        this.lastName = lastName;
    }

    /** The form in which two spellings of one mailbox compare equal. */
    public static String addressKey(String email) {
        return email.toLowerCase(Locale.ROOT);
    }

    public void changeEmail(String email) {
        this.email = email;
    }

    public void anonymise() {
        this.firstName = "";
        this.lastName = "Anonymised";
        this.email = "anonymised-" + id + "@example.invalid";
    }

    public String getDisplayName() {
        return (firstName + " " + lastName).trim();
    }
}
