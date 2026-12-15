package org.courtside.notification.internal;

import jakarta.mail.internet.MimeMessage;
import org.courtside.AbstractIntegrationTest;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;

class PasswordResetCodeHandoverTest extends AbstractIntegrationTest {

    private static final Pattern CODE = Pattern.compile("^Code:\\s*(\\S+)\\s*$", Pattern.MULTILINE);

    @Autowired private WebApplicationContext context;
    @Autowired private MailOutbox outbox;
    @Autowired private IdentityTestFixture identity;
    @Autowired private JdbcClient jdbc;
    @Autowired private TransactionTemplate transactions;

    private final ExecutorService member = Executors.newSingleThreadExecutor();
    private final ExecutorService probe = Executors.newSingleThreadExecutor();
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @AfterEach
    void tearDown() {
        member.shutdownNow();
        probe.shutdownNow();
    }

    @Test
    void givenAMemberWhoTypesTheCodeTheMomentItArrives_whenTheyRedeemIt_thenTheCodeIsAccepted() throws Exception {
        // given
        String username = "doe.jane." + UUID.randomUUID().toString().substring(0, 8);
        UUID person = identity.createPerson("Jane", "Doe", "jane.doe@example.org");
        UUID account = identity.createEnabledAccount(person, username, Set.of(Role.MEMBER));
        AtomicReference<Future<MvcResult>> redemption = new AtomicReference<>();
        AtomicReference<Boolean> accountFreeWhileHandingOver = new AtomicReference<>();
        doAnswer(invocation -> {
            invocation.callRealMethod();
            MimeMessage mail = invocation.getArgument(0);
            Matcher code = CODE.matcher(MailBodies.textOf(mail.getContent()));
            if (code.find()) {
                accountFreeWhileHandingOver.set(probe.submit(() -> rowIsFree(account)).get(10, TimeUnit.SECONDS));
                redemption.set(member.submit(() -> post("/api/account-recovery/password/redemption",
                        "{\"code\":\"" + code.group(1) + "\",\"password\":\"a-password-nobody-guessed\"}")));
            }
            return null;
        }).when(sender).send(any(MimeMessage.class));
        post("/api/account-recovery/password", "{\"username\":\"" + username + "\"}");

        // when
        jdbc.sql("UPDATE message_record SET next_attempt_at = queued_at WHERE account_id = :id AND state = 'QUEUED'")
                .param("id", account).update();
        outbox.deliverDue();

        // then
        assertThat(accountFreeWhileHandingOver.get())
                .as("a handover that holds the account row makes every request on the account wait for the relay")
                .isTrue();
        assertThat(redemption.get().get(30, TimeUnit.SECONDS).getResponse().getStatus())
                .as("a code the relay has accepted is one the member can already read, so it must already redeem")
                .isEqualTo(204);
    }

    private boolean rowIsFree(UUID account) {
        try {
            return transactions.execute(status ->
                    jdbc.sql("SELECT id FROM user_account WHERE id = :id FOR UPDATE NOWAIT")
                            .param("id", account).query(UUID.class).optional().isPresent());
        } catch (DataAccessException locked) {
            return false;
        }
    }

    private MvcResult post(String path, String body) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(path)
                        .with(request -> {
                            request.setRemoteAddr("192.0.2.40");
                            return request;
                        })
                        .with(csrf()).contentType("application/json").content(body))
                .andReturn();
    }
}
