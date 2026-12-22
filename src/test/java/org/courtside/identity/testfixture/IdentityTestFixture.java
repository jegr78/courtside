package org.courtside.identity.testfixture;

import lombok.RequiredArgsConstructor;
import org.courtside.identity.Person;
import org.courtside.identity.PersonRepository;
import org.courtside.identity.Role;
import org.courtside.identity.UserAccount;
import org.courtside.identity.UserAccountRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;

import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@RequiredArgsConstructor
public class IdentityTestFixture {

    private final PersonRepository persons;
    private final UserAccountRepository accounts;
    private final UserDetailsService userDetails;
    private final PasswordEncoder passwordEncoder;
    private final JdbcClient jdbc;

    public void signInAs(String username) {
        UserDetails details = userDetails.loadUserByUsername(username);
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(details, null, details.getAuthorities()));
    }

    public void signOut() {
        SecurityContextHolder.clearContext();
    }

    public UUID createPerson(String firstName, String lastName) {
        String email = (firstName + "." + lastName).toLowerCase(Locale.ROOT) + "@example.org";
        return createPerson(firstName, lastName, email);
    }

    public UUID createPerson(String firstName, String lastName, String email) {
        return persons.save(new Person(firstName, lastName, email)).getId();
    }

    public UUID createAccount(UUID personId, String username, Set<Role> roles) {
        return createAccount(personId, username, "synthetic-test-password-hash", roles);
    }

    public UUID createAccount(UUID personId, String username, String passwordHash, Set<Role> roles) {
        Person person = persons.findById(personId).orElseThrow();
        return accounts.save(new UserAccount(person, username, passwordHash, roles, "de")).getId();
    }

    // What a person holds after a board member adds them and before the message reaches them: no
    // password at all, which is what says nothing has been issued yet.
    public UUID createAccountAwaitingCredentials(UUID personId, String username, Set<Role> roles) {
        Person person = persons.findById(personId).orElseThrow();
        UserAccount account = UserAccount.awaitingCredentials(person, username, roles, "de");
        account.enable();
        return accounts.save(account).getId();
    }

    public void issueCredential(UUID accountId, String credential, java.time.Instant expiresAt) {
        UserAccount account = accounts.findById(accountId).orElseThrow();
        account.credentialsIssued(passwordEncoder.encode(credential), expiresAt);
        accounts.save(account);
    }

    // The bootstrap administrator's shape: a password that came from the environment, which must
    // still be replaced and which no deadline binds.
    public UUID createAccountWithEnvironmentCredential(UUID personId, String username,
                                                       String passwordHash, Set<Role> roles) {
        UUID accountId = createEnabledAccount(personId, username, passwordHash, roles);
        UserAccount account = accounts.findById(accountId).orElseThrow();
        account.requirePasswordChange();
        accounts.save(account);
        return accountId;
    }

    public UUID createEnabledAccount(UUID personId, String username, Set<Role> roles) {
        return createEnabledAccount(personId, username, "synthetic-test-password-hash", roles);
    }

    public UUID createEnabledAccount(UUID personId, String username, String passwordHash, Set<Role> roles) {
        UserAccount account = accounts.findById(createAccount(personId, username, passwordHash, roles)).orElseThrow();
        account.enable();
        return accounts.save(account).getId();
    }

    public void recordSignIn(UUID accountId, Instant signedInAt) {
        jdbc.sql("UPDATE user_account SET last_login_at = :signedInAt WHERE id = :id")
                .param("signedInAt", Timestamp.from(signedInAt))
                .param("id", accountId)
                .update();
    }

    public void registerSecurityKey(UUID accountId, String label, Instant createdAt, Instant lastUsedAt) {
        jdbc.sql("INSERT INTO user_entities (id, account_id, name) VALUES (:holder, :account, 'holder')")
                .param("holder", "holder-" + accountId).param("account", accountId).update();
        jdbc.sql("""
                        INSERT INTO user_credentials (credential_id, user_entity_user_id, public_key, signature_count,
                            uv_initialized, backup_eligible, public_key_credential_type, backup_state,
                            attestation_object, attestation_client_data_json, created, last_used, label)
                        VALUES (:credential, :holder, decode('01', 'hex'), 0, true, false, 'public-key', false,
                            decode('01', 'hex'), decode('01', 'hex'), :created, :used, :label)
                        """)
                .param("credential", "credential-" + accountId).param("holder", "holder-" + accountId)
                .param("created", Timestamp.from(createdAt)).param("used", Timestamp.from(lastUsedAt))
                .param("label", label).update();
    }

    public void registerAuthenticatorApp(UUID accountId, Instant lastCode) {
        jdbc.sql("INSERT INTO account_mfa (account_id, totp_secret, totp_last_step) VALUES (:account, 'sealed-secret', :step)")
                .param("account", accountId).param("step", lastCode.getEpochSecond() / 30).update();
    }

    public void requirePasswordChange(String username) {
        UserAccount account = accounts.findByUsername(username).orElseThrow();
        account.requirePasswordChange();
        accounts.save(account);
    }

    public void renamePerson(UUID personId, String firstName, String lastName) {
        Person person = persons.findById(personId).orElseThrow();
        person.rename(firstName, lastName);
        persons.saveAndFlush(person);
    }

    public void disableAccount(UUID accountId) {
        UserAccount account = accounts.findById(accountId).orElseThrow();
        account.disable();
        accounts.saveAndFlush(account);
    }

    public void changeLocale(UUID accountId, String locale) {
        UserAccount account = accounts.findById(accountId).orElseThrow();
        account.changeLocale(locale);
        accounts.saveAndFlush(account);
    }

    public void removeAccount(UUID accountId) {
        accounts.deleteById(accountId);
        accounts.flush();
    }

    public UUID createPersonWithLeadingIdDigitIn(
            String firstName, String lastName, String email, String allowedDigits) {
        Person person = new Person(firstName, lastName, email);
        while (allowedDigits.indexOf(person.getId().toString().charAt(0)) < 0) {
            person = new Person(firstName, lastName, email);
        }
        return persons.save(person).getId();
    }

    public boolean personExists(UUID personId) {
        return persons.existsById(personId);
    }

    public String personName(UUID personId) {
        return persons.findById(personId).orElseThrow().getDisplayName();
    }

    public boolean accountExists(UUID accountId) {
        return accounts.existsById(accountId);
    }

    public boolean isAccountEnabled(UUID accountId) {
        return accounts.findById(accountId).orElseThrow().isEnabled();
    }

    public Set<Role> accountRoles(UUID accountId) {
        return accounts.findById(accountId).orElseThrow().getRoles();
    }

    public boolean isPasswordChangeRequired(String username) {
        return accounts.findByUsername(username).orElseThrow().isPasswordChangeRequired();
    }

    public boolean credentialSignsIn(UUID accountId, String credential) {
        return passwordEncoder.matches(credential, storedCredentialHash(accountId));
    }

    public String storedCredentialHash(UUID accountId) {
        return accounts.findById(accountId).orElseThrow().getPasswordHash();
    }

    public long securityEpoch(UUID accountId) {
        return accounts.findById(accountId).orElseThrow().getSecurityEpoch();
    }

    public UUID accountIdOf(UUID personId) {
        return accounts.findByPersonId(personId).orElseThrow().getId();
    }

    public UUID personIdForUsername(String username) {
        return accounts.findByUsername(username).orElseThrow().getPerson().getId();
    }
}
