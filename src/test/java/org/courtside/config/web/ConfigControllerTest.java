package org.courtside.config.web;

import org.courtside.AbstractIntegrationTest;
import org.courtside.credit.testfixture.CreditTestFixture;
import org.courtside.payment.testfixture.PaymentTestFixture;
import org.courtside.identity.Role;
import org.courtside.identity.testfixture.IdentityTestFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.OffsetDateTime;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ConfigControllerTest extends AbstractIntegrationTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private IdentityTestFixture identity;

    @Autowired
    private CreditTestFixture credit;

    @Autowired
    private PaymentTestFixture payments;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @Test
    void whenReadingThePublicConfigWithoutAuthentication_thenItIsServed() throws Exception {
        // when / then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clubName").value("Courtside"))
                .andExpect(jsonPath("$.primaryColor").value("#AF5030"))
                .andExpect(jsonPath("$.defaultLocale").value("de"))
                .andExpect(jsonPath("$.slotMinutes").value(30))
                .andExpect(jsonPath("$.timeZone").value("Europe/Berlin"));
    }

    @Test
    void givenNoUploadedLogo_whenReadingIt_thenTheTypedNotFoundProblemIsServed() throws Exception {
        // when / then
        mockMvc.perform(get("/api/public/config/logo"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:club-logo-not-found"))
                .andExpect(jsonPath("$.detail").value("This instance has no uploaded club logo"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenUploadingALogo_thenItIsStoredAndServedFromThePublicOrigin() throws Exception {
        // given
        byte[] content = image("png", 32, 24);

        // when
        mockMvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/admin/config/logo")
                        .file(new MockMultipartFile("file", "club.png", "image/svg+xml", content))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.logoUploaded").value(true))
                .andExpect(jsonPath("$.logoFallbackUrl").isEmpty())
                .andExpect(jsonPath("$.logoUrl").value(org.hamcrest.Matchers.matchesPattern(
                        "^/api/public/config/logo\\?v=[0-9a-f]{64}$")));

        // then
        String digest = jdbc.sql("SELECT logo_digest FROM club_config").query(String.class).single();
        String effectiveUrl = "/api/public/config/logo?v=" + digest;
        byte[] served = mockMvc.perform(get(effectiveUrl))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Cache-Control", "max-age=31536000, public, immutable"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("ETag", org.hamcrest.Matchers.matchesPattern("\"[0-9a-f]{64}\"")))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .contentType(MediaType.IMAGE_PNG))
                .andReturn().getResponse().getContentAsByteArray();
        BufferedImage decoded = ImageIO.read(new java.io.ByteArrayInputStream(served));
        assertThat(decoded.getWidth()).isEqualTo(32);
        assertThat(decoded.getHeight()).isEqualTo(24);
        mockMvc.perform(get("/api/public/config/logo"))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Cache-Control", "no-cache"));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.logoUrl").value(org.hamcrest.Matchers.matchesPattern(
                        "^/api/public/config/logo/header\\?v=[0-9a-f]{64}$")));
        mockMvc.perform(get("/manifest.webmanifest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.icons[0].src").value(org.hamcrest.Matchers.matchesPattern(
                        "^/api/public/config/logo\\?v=[0-9a-f]{64}$")));
        mockMvc.perform(get("/api/public/config/logo?v=" + "0".repeat(64)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:club-logo-not-found"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnUploadedLogoAndAUrlFallback_whenDeletingTheUpload_thenTheFallbackIsEffective() throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());
        mockMvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/admin/config/logo")
                        .file(new MockMultipartFile("file", "club.png", "image/png", image("png", 16, 16)))
                        .with(csrf()))
                .andExpect(status().isOk());

        // when / then
        mockMvc.perform(delete("/api/admin/config/logo").with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.logoUploaded").value(false))
                .andExpect(jsonPath("$.logoFallbackUrl").value("/branding/logo.svg"))
                .andExpect(jsonPath("$.logoUrl").value("/branding/logo.svg"));
        mockMvc.perform(get("/api/public/config/logo"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:club-logo-not-found"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenActiveContent_whenUploadingALogo_thenTheTypedViolationIsReturned() throws Exception {
        // given
        byte[] content = "<svg onload='alert(1)'></svg>".getBytes(java.nio.charset.StandardCharsets.UTF_8);

        // when / then
        mockMvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/admin/config/logo")
                        .file(new MockMultipartFile("file", "club.svg", "image/png", content))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:invalid-club-logo"))
                .andExpect(jsonPath("$.detail").value("The uploaded club logo is not usable"))
                .andExpect(jsonPath("$.violations[0].code").value("config.logo.format"));
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenAMember_whenUploadingALogo_thenItIsForbidden() throws Exception {
        // when / then
        mockMvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/admin/config/logo")
                        .file(new MockMultipartFile("file", "club.png", "image/png", image("png", 8, 8)))
                        .with(csrf()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:access-denied"));
    }

    @Test
    void whenReadingThePublicConfig_thenItPublishesNothingOnlyABoardShouldSee()
            throws Exception {
        // when / then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newAccountCredentialHours").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.passwordResetCredentialHours").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.passwordResetTokenMinutes").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.bookingReminderHours").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.logoUploaded").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.logoFallbackUrl").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.noMembershipTypeRuleSetId").doesNotHaveJsonPath());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void whenReadingTheAdministrativeConfig_thenEveryUnsetFieldIsAnExplicitNull() throws Exception {
        // when / then
        ResultActions answer = mockMvc.perform(get("/api/admin/config")).andExpect(status().isOk());
        // the setup overview compares this answer against factory values, so an unset field has to
        // arrive as a null rather than as a missing key
        for (String field : new String[]{"logoUrl", "imprintUrl", "privacyUrl", "documentationUrl", "shortName",
                "logoFallbackUrl", "noMembershipTypeRuleSetId"}) {
            answer.andExpect(jsonPath("$." + field).hasJsonPath())
                    .andExpect(jsonPath("$." + field).doesNotExist());
        }
    }

    @Test
    void whenReadingTheManifestWithoutAuthentication_thenItUsesTheClubBranding() throws Exception {
        // when / then
        mockMvc.perform(get("/manifest.webmanifest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Courtside"))
                .andExpect(jsonPath("$.short_name").value("Courtside"))
                .andExpect(jsonPath("$.theme_color").value("#AF5030"))
                .andExpect(jsonPath("$.icons[0].src").value("/icon.svg"));
    }

    @Test
    void givenAClubLogo_whenReadingTheManifest_thenTheUnsetIconTypeIsAbsentRatherThanNull()
            throws Exception {
        // given
        jdbc.sql("UPDATE club_config SET logo_url = 'https://cdn.example.org/logo.png'").update();

        // when / then
        mockMvc.perform(get("/manifest.webmanifest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.icons[0].src").value("https://cdn.example.org/logo.png"))
                .andExpect(jsonPath("$.icons[0].type").doesNotExist());
    }

    @Test
    @WithMockUser(username = "doe.jane", roles = "MEMBER")
    void givenAMember_whenChangingTheConfig_thenItIsForbidden() throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.title").value("Not allowed"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnUnknownProperty_whenChangingTheConfig_thenTheRequestIsRejectedWithoutMutation()
            throws Exception {
        // given
        String request = configJson("Example Tennis Club").replace("\"clubName\":",
                "\"unexpectedRole\": \"ADMIN\", \"clubName\":");

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(request)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clubName").value("Courtside"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAClientChosenJavaType_whenChangingTheConfig_thenDeserializationRefusesIt()
            throws Exception {
        // given
        String request = configJson("Example Tennis Club").replace("\"clubName\":",
                "\"@class\": \"org.courtside.api.ApiClubConfigRequest\", \"clubName\":");

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(request)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("@class"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.UnknownField"));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clubName").value("Courtside"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingTheConfig_thenThePublicEndpointServesTheNewValues()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // when / then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clubName").value("Example Tennis Club"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingTheSlotDuration_thenTheBookingGridUsesTheNewValue()
            throws Exception {
        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 15"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slotMinutes").value(15));

        // then
        mockMvc.perform(get("/api/public/booking-grid"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slotMinutes").value(15));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingTheTimeZone_thenTheBookingGridUsesTheNewValue()
            throws Exception {
        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "Europe/Berlin", "Pacific/Auckland"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.timeZone").value("Pacific/Auckland"));

        // then
        mockMvc.perform(get("/api/public/booking-grid"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.timeZone").value("Pacific/Auckland"));
    }

    @WithMockUser(username = "admin", roles = "ADMIN")
    @ParameterizedTest
    @ValueSource(strings = {"ABC", "XAU"})
    void givenACurrencyCodeWithoutAMinorUnitOrUnknown_whenChangingTheConfig_thenTheFieldIsRefused(String code)
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"currency\": \"" + code + "\","))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("currency"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Currency"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAccountHoldingCredit_whenTheClubChangesItsCurrency_thenTheChangeWaitsForThePayout() throws Exception {
        // given
        UUID person = identity.createPerson("John", "Roe", "john.roe@example.org");
        credit.credit(identity.createEnabledAccount(person, "roe.john", Set.of(Role.EXTERNAL)), 1500);

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"currency\": \"CHF\","))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:currency-change-blocked-by-credit"));
        mockMvc.perform(get("/api/public/config")).andExpect(jsonPath("$.currency").value("EUR"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPayPalRefundNotYetAnswered_whenTheClubChangesItsCurrency_thenTheChangeWaitsForIt() throws Exception {
        // given
        UUID person = identity.createPerson("John", "Roe", "john.roe@example.org");
        payments.pendingRefund(identity.createEnabledAccount(person, "roe.john", Set.of(Role.EXTERNAL)),
                UUID.randomUUID());

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"currency\": \"CHF\","))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:currency-change-blocked-by-credit"))
                .andExpect(jsonPath("$.violations[0].code").value("config.currency.refundPending"));
        mockMvc.perform(get("/api/public/config")).andExpect(jsonPath("$.currency").value("EUR"));
    }

    @ParameterizedTest
    @CsvSource({"ALL, 2", "IQD, 3", "JPY, 0", "EUR, 2"})
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAClubCurrency_whenTheConfigIsRead_thenItCarriesTheFractionDigitsTheServerChargesIn(String code,
                                                                                                int digits)
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"currency\": \"" + code + "\","))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currencyFractionDigits").value(digits));

        // when / then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currency").value(code))
                .andExpect(jsonPath("$.currencyFractionDigits").value(digits));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenTheClubChoosingFrancs_whenTheConfigIsRead_thenEveryVisitorSeesTheCurrencyAndLeavingItOutKeepsIt()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"currency\": \"CHF\","))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currency").value("CHF"));

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currency").value("CHF"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAClubThatAdmitsExternalBookings_whenTheSessionIsRead_thenEveryVisitorLearnsItAndLeavingItOutKeepsIt()
            throws Exception {
        // given
        mockMvc.perform(get("/api/session")).andExpect(jsonPath("$.externalBookings").value(false));
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"externalBookings\": true,"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.externalBookings").value(true));

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/session")).andExpect(jsonPath("$.externalBookings").value(true));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenRegistrationTexts_whenTheBoardSavesThem_thenVisitorsReadThemAndLeavingThemOutKeepsThem()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextDe\": \"  Gäste zahlen am Platz.  \","
                                        + " \"registrationTextEn\": \"Guests pay at the court.\","))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationTextDe").value("Gäste zahlen am Platz."));

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(jsonPath("$.registrationTextDe").value("Gäste zahlen am Platz."))
                .andExpect(jsonPath("$.registrationTextEn").value("Guests pay at the court."));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAStoredRegistrationText_whenTheBoardBlanksIt_thenVisitorsReadNone() throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextEn\": \"Guests pay at the court.\","))
                        .with(csrf()))
                .andExpect(status().isOk());

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextEn\": \" \","))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(jsonPath("$.registrationTextEn").doesNotExist());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenBothRegistrationTexts_whenTheBoardSendsOne_thenTheOtherStays() throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextDe\": \"Gäste zahlen am Platz.\","
                                        + " \"registrationTextEn\": \"Guests pay at the court.\","))
                        .with(csrf()))
                .andExpect(status().isOk());

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextEn\": \"Guests pay online.\","))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationTextDe").value("Gäste zahlen am Platz."))
                .andExpect(jsonPath("$.registrationTextEn").value("Guests pay online."));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenARegistrationTextOfExactlyItsLengthWithAnEmoji_whenTheBoardSavesIt_thenItIsStored() throws Exception {
        // given
        String text = "x".repeat(1999) + "\uD83C\uDFBE";

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextDe\": \"" + text + "\","))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationTextDe").value(text));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenARegistrationTextBeyondItsLength_whenTheBoardSavesIt_thenTheFieldIsRefused() throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30,",
                                "\"slotMinutes\": 30, \"registrationTextDe\": \"" + "x".repeat(2001) + "\","))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("registrationTextDe"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnInvalidTimeZone_whenChangingTheConfig_thenItIsRejected() throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "Europe/Berlin", "Moon/Tranquility"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("timeZone"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.TimeZone"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAFixedOffsetTimeZone_whenChangingTheConfig_thenItIsRejected() throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "Europe/Berlin", "+02:00"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("timeZone"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"CONFIRMED", "PENDING_PAYMENT"})
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAFutureBookingOutsideTheNewGrid_whenChangingTheSlotDuration_thenItIsRejected(String status)
            throws Exception {
        // given
        jdbc.sql("""
                INSERT INTO court (id, number, active)
                VALUES ('dddddddd-0000-0000-0000-000000000001', 1, true)
                """).update();
        jdbc.sql("""
                INSERT INTO booking (id, card_id, status, payment_expires_at)
                VALUES ('aaaaaaaa-0000-0000-0000-000000000001',
                        '11111111-1111-1111-1111-111111111111', :status,
                        CASE WHEN :status = 'PENDING_PAYMENT' THEN TIMESTAMPTZ '2026-05-12T10:15:00Z' END)
                """).param("status", status).update();
        jdbc.sql("""
                INSERT INTO court_allocation (id, booking_id, court_id, starts_at, ends_at, status)
                VALUES ('bbbbbbbb-0000-0000-0000-000000000001',
                        'aaaaaaaa-0000-0000-0000-000000000001',
                        'dddddddd-0000-0000-0000-000000000001',
                        '2026-05-12T16:30:00Z', '2026-05-12T17:00:00Z', :status)
                """).param("status", status).update();

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 60"))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:slot-duration-conflict"))
                .andExpect(jsonPath("$.violations[0].code").value("config.slotMinutes.futureBookingConflict"))
                .andExpect(jsonPath("$.violations[0].params.slotMinutes").value(60));
    }

    @ParameterizedTest
    @ValueSource(strings = {"CONFIRMED", "PENDING_PAYMENT"})
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAFutureBooking_whenChangingTheTimeZone_thenItIsRejected(String status) throws Exception {
        // given
        jdbc.sql("""
                INSERT INTO court (id, number, active)
                VALUES ('dddddddd-0000-0000-0000-000000000001', 1, true)
                """).update();
        jdbc.sql("""
                INSERT INTO booking (id, card_id, status, payment_expires_at)
                VALUES ('aaaaaaaa-0000-0000-0000-000000000001',
                        '11111111-1111-1111-1111-111111111111', :status,
                        CASE WHEN :status = 'PENDING_PAYMENT' THEN TIMESTAMPTZ '2026-05-12T10:15:00Z' END)
                """).param("status", status).update();
        jdbc.sql("""
                INSERT INTO court_allocation (id, booking_id, court_id, starts_at, ends_at, status)
                VALUES ('bbbbbbbb-0000-0000-0000-000000000001',
                        'aaaaaaaa-0000-0000-0000-000000000001',
                        'dddddddd-0000-0000-0000-000000000001',
                        '2026-09-12T16:30:00Z', '2026-09-12T17:00:00Z', :status)
                """).param("status", status).update();

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "Europe/Berlin", "Pacific/Auckland"))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:time-zone-conflict"))
                .andExpect(jsonPath("$.violations[0].code").value(
                        "config.timeZone.futureBookingConflict"))
                .andExpect(jsonPath("$.violations[0].params.timeZone").value("Pacific/Auckland"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAFutureBooking_whenChangingGridAndTimeZoneTogether_thenBothGatesSeeTheNewValues()
            throws Exception {
        // given
        confirmedBookingAt("2026-08-20T16:00:00Z", "2026-08-20T17:00:00Z");

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#1f6feb",
                                 "accentColor": "#f78166", "defaultLocale": "en",
                                 "timeZone": "Pacific/Auckland", "slotMinutes": 45,
                                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:time-zone-conflict"))
                .andExpect(jsonPath("$.violations[0].code")
                        .value("config.timeZone.futureBookingConflict"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenOpeningHoursOutsideTheNewGrid_whenChangingTheSlotDuration_thenItIsRejected()
            throws Exception {
        // given
        jdbc.sql("""
                INSERT INTO opening_hours (id, version_id, day_of_week, opens_at, closes_at)
                VALUES ('eeeeeeee-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000100',
                        1, '08:30', '20:30')
                """).update();

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 60"))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:slot-duration-conflict"))
                .andExpect(jsonPath("$.violations[0].code").value("config.slotMinutes.openingHoursConflict"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenOnlyAReplacedWeekOutsideTheNewGrid_whenChangingTheSlotDuration_thenItIsAccepted()
            throws Exception {
        // given
        jdbc.sql("""
                INSERT INTO opening_hours (id, version_id, day_of_week, opens_at, closes_at)
                VALUES ('eeeeeeee-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000100',
                        1, '08:30', '20:30')
                """).update();
        jdbc.sql("INSERT INTO opening_hours_version (id, effective_from) VALUES (?, DATE '2026-05-01')")
                .param(UUID.fromString("eeeeeeee-0000-0000-0000-000000000101")).update();

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 60"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slotMinutes").value(60));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAScheduledWeekOutsideTheNewGrid_whenChangingTheSlotDuration_thenItIsRejected()
            throws Exception {
        // given
        UUID november = UUID.fromString("eeeeeeee-0000-0000-0000-000000000101");
        jdbc.sql("INSERT INTO opening_hours_version (id, effective_from) VALUES (?, DATE '2026-11-01')")
                .param(november).update();
        jdbc.sql("""
                INSERT INTO opening_hours (id, version_id, day_of_week, opens_at, closes_at)
                VALUES ('eeeeeeee-0000-0000-0000-000000000001', ?, 1, '08:30', '20:30')
                """).param(november).update();

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 60"))
                        .with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.violations[0].code").value("config.slotMinutes.openingHoursConflict"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenASlotDurationOutsideThePermittedSteps_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"slotMinutes\": 30", "\"slotMinutes\": 7"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("slotMinutes"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAColourThatIsNotAHexTriplet_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "blue",
                                 "accentColor": "#f78166", "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("primaryColor"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenThePrimaryColorIsMissing_whenChangingTheConfig_thenTheViolationNamesTheField()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "accentColor": "#f78166",
                                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("primaryColor"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.NotNull"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenTheAccentColorIsMissing_whenChangingTheConfig_thenTheViolationNamesTheField()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#004f2d",
                                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("accentColor"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.NotNull"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenTheDefaultLocaleIsMissing_whenChangingTheConfig_thenTheViolationNamesTheField()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#004f2d",
                                 "accentColor": "#f78166", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("defaultLocale"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.NotNull"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenALogoUrlThatIsNeitherAbsoluteNorARootRelativePath_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then
        String body = mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#004f2d",
                                 "accentColor": "#f78166", "logoUrl": "javascript:alert(1)",
                                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("logoUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"))
                .andExpect(jsonPath("$.fieldErrors[0].params").isEmpty())
                .andExpect(jsonPath("$.fieldErrors[0].message").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("https?");
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnInsecureRemoteLogoUrl_whenChangingTheConfig_thenTheLogoFieldIsRejected()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("/branding/logo.svg", "http://images.example.org/logo.svg"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("logoUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenASecureRemoteLogoUrl_whenChangingTheConfig_thenItRemainsSupported()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("/branding/logo.svg", "https://images.example.org/logo.svg"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.logoUrl").value("https://images.example.org/logo.svg"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAClubNameLongerThanTheLimit_whenChangingTheConfig_thenTheViolationCarriesSizeParams()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "%s", "primaryColor": "#004f2d",
                                 "accentColor": "#f78166", "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """.formatted("A".repeat(101)))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("clubName"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Size"))
                .andExpect(jsonPath("$.fieldErrors[0].params.length()").value(2))
                .andExpect(jsonPath("$.fieldErrors[0].params.min").value(0))
                .andExpect(jsonPath("$.fieldErrors[0].params.max").value(100));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenALogoUrlThatIsProtocolRelative_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#004f2d",
                                 "accentColor": "#f78166", "logoUrl": "//evil.example/x.png",
                                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("logoUrl"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnUnsupportedDefaultLocale_whenChangingTheConfig_thenItIsRejected() throws Exception {
        // when / then — a well-formed tag, so the shipped set is the only thing that can refuse it
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("\"defaultLocale\": \"de\"", "\"defaultLocale\": \"fr\""))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("defaultLocale"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Language"));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.defaultLocale").value("de"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenSomethingThatIsNotALanguageTag_whenChangingTheConfig_thenTheShapeRefusesIt()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("\"defaultLocale\": \"de\"", "\"defaultLocale\": \"not a tag!\""))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("defaultLocale"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenALogoUrlThatIsBackslashRelative_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"clubName": "Example Tennis Club", "primaryColor": "#004f2d",
                                 "accentColor": "#f78166", "logoUrl": "/\\\\evil.example",
                                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                                """)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("logoUrl"));
    }

    private void confirmedBookingAt(String startsAt, String endsAt) {
        jdbc.sql("""
                INSERT INTO court (id, number, active)
                VALUES ('dddddddd-0000-0000-0000-000000000001', 1, true)
                ON CONFLICT (id) DO NOTHING
                """).update();
        jdbc.sql("""
                INSERT INTO booking (id, card_id, status)
                VALUES ('aaaaaaaa-0000-0000-0000-000000000001',
                        '11111111-1111-1111-1111-111111111111', 'CONFIRMED')
                ON CONFLICT (id) DO NOTHING
                """).update();
        jdbc.sql("""
                INSERT INTO court_allocation (id, booking_id, court_id, starts_at, ends_at, status)
                VALUES ('bbbbbbbb-0000-0000-0000-000000000001',
                        'aaaaaaaa-0000-0000-0000-000000000001',
                        'dddddddd-0000-0000-0000-000000000001', ?, ?, 'CONFIRMED')
                """)
                .params(OffsetDateTime.parse(startsAt), OffsetDateTime.parse(endsAt))
                .update();
    }


    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingHowLongACredentialLasts_thenTheClubIsNotStuckWithTheDefault()
            throws Exception {
        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("\"newAccountCredentialHours\": 168",
                                        "\"newAccountCredentialHours\": 72"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newAccountCredentialHours").value(72));

        // then — a board that knows its own members can say so, and it survives the round trip
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.newAccountCredentialHours").value(72))
                .andExpect(jsonPath("$.passwordResetCredentialHours").value(24));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenAskingForAValidityOutsideTheAllowedRange_thenItIsRefusedByTheField()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club")
                                .replace("\"newAccountCredentialHours\": 168",
                                        "\"newAccountCredentialHours\": 0"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("newAccountCredentialHours"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAFreshInstance_whenReadingTheAccessSettings_thenTheyAreFifteenMinutesEitherSideAndSixDigits()
            throws Exception {
        // when / then
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessLeadMinutes").value(15))
                .andExpect(jsonPath("$.accessLagMinutes").value(15))
                .andExpect(jsonPath("$.accessCodeLength").value(6));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(jsonPath("$.accessCodeLength").doesNotHaveJsonPath());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingTheAccessSettings_thenTheyPersistAndARequestWithoutThemKeepsThem()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"bookingReminderHours\": 24",
                                "\"bookingReminderHours\": 24, \"accessLeadMinutes\": 0,"
                                        + " \"accessLagMinutes\": 240, \"accessCodeLength\": 4"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessLeadMinutes").value(0));

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(jsonPath("$.accessLeadMinutes").value(0))
                .andExpect(jsonPath("$.accessLagMinutes").value(240))
                .andExpect(jsonPath("$.accessCodeLength").value(4));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAccessSettingsOutsideTheirRanges_whenChangingTheConfig_thenEachIsRefusedByItsField()
            throws Exception {
        for (String setting : List.of("\"accessLeadMinutes\": 241", "\"accessLagMinutes\": -1",
                "\"accessCodeLength\": 3", "\"accessCodeLength\": 9")) {
            // when / then
            mockMvc.perform(put("/api/admin/config")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(configJson("Example Tennis Club").replace("\"bookingReminderHours\": 24",
                                    "\"bookingReminderHours\": 24, " + setting))
                            .with(csrf()))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                    .andExpect(jsonPath("$.fieldErrors[0].field")
                            .value(setting.substring(1, setting.indexOf('"', 1))));
        }
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(jsonPath("$.accessLeadMinutes").value(15))
                .andExpect(jsonPath("$.accessCodeLength").value(6));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAnAdmin_whenChangingHowLongReadMessagesStay_thenItPersistsAndARequestWithoutItKeepsIt()
            throws Exception {
        // given
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(jsonPath("$.readNotificationDays").value(90));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(jsonPath("$.readNotificationDays").doesNotHaveJsonPath());
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace("\"bookingReminderHours\": 24",
                                "\"bookingReminderHours\": 24, \"readNotificationDays\": 3650"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.readNotificationDays").value(3650));

        // when
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // then
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(jsonPath("$.readNotificationDays").value(3650));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAReadMessagePeriodOutsideItsRange_whenChangingTheConfig_thenItIsRefusedByItsField() throws Exception {
        for (String days : List.of("0", "3651")) {
            // when / then
            mockMvc.perform(put("/api/admin/config")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(configJson("Example Tennis Club").replace("\"bookingReminderHours\": 24",
                                    "\"bookingReminderHours\": 24, \"readNotificationDays\": " + days))
                            .with(csrf()))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                    .andExpect(jsonPath("$.fieldErrors[0].field").value("readNotificationDays"));
        }
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(jsonPath("$.readNotificationDays").value(90));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPrivacyUrl_whenChangingTheConfig_thenThePublicConfigurationCarriesItBesideTheImprint()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.privacyUrl")
                        .value("https://example-tennis-club.example/privacy"));

        // when / then
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.imprintUrl")
                        .value("https://example-tennis-club.example/imprint"))
                .andExpect(jsonPath("$.privacyUrl")
                        .value("https://example-tennis-club.example/privacy"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenADocumentationUrl_whenChangingTheConfig_thenThePublicConfigurationCarriesIt()
            throws Exception {
        // given
        String configuration = configJson("Example Tennis Club").replace(
                "\"defaultLocale\": \"de\"",
                "\"documentationUrl\": \"https://docs.example.org/courtside\", \"defaultLocale\": \"de\"");

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configuration)
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentationUrl")
                        .value("https://docs.example.org/courtside"));
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentationUrl")
                        .value("https://docs.example.org/courtside"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAStoredDocumentationUrl_whenItIsCleared_thenEveryProjectionSendsAnExplicitNull()
            throws Exception {
        // given
        String configuration = configJson("Example Tennis Club").replace(
                "\"defaultLocale\": \"de\"",
                "\"documentationUrl\": \"https://docs.example.org/courtside\", \"defaultLocale\": \"de\"");
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configuration)
                        .with(csrf()))
                .andExpect(status().isOk());

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configuration.replace(
                                "\"documentationUrl\": \"https://docs.example.org/courtside\"",
                                "\"documentationUrl\": null"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentationUrl").hasJsonPath())
                .andExpect(jsonPath("$.documentationUrl").doesNotExist());
        mockMvc.perform(get("/api/admin/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentationUrl").hasJsonPath())
                .andExpect(jsonPath("$.documentationUrl").doesNotExist());
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentationUrl").hasJsonPath())
                .andExpect(jsonPath("$.documentationUrl").doesNotExist());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenADocumentationUrlWithAnActiveScheme_whenChangingTheConfig_thenTheRejectionNamesTheField()
            throws Exception {
        // given
        String configuration = configJson("Example Tennis Club").replace(
                "\"defaultLocale\": \"de\"",
                "\"documentationUrl\": \"javascript:alert(1)\", \"defaultLocale\": \"de\"");

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configuration)
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("documentationUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAStoredPrivacyUrl_whenItIsClearedAgain_thenTheFooterHasNothingLeftToRender()
            throws Exception {
        // given
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club"))
                        .with(csrf()))
                .andExpect(status().isOk());

        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "\"privacyUrl\": \"https://example-tennis-club.example/privacy\"",
                                "\"privacyUrl\": null"))
                        .with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.privacyUrl").doesNotExist());
        mockMvc.perform(get("/api/public/config"))
                .andExpect(jsonPath("$.privacyUrl").doesNotExist());
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPrivacyUrlWithAnActiveScheme_whenChangingTheConfig_thenTheRejectionNamesTheField()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "https://example-tennis-club.example/privacy", "javascript:alert(1)"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("privacyUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPrivacyUrlABrowserWouldStripOffThisOrigin_whenChangingTheConfig_thenItIsRejected()
            throws Exception {
        // when / then — a browser removes the tab before parsing, so this would reach the same
        // target as "//evil.example", which the leading-slash rule exists to refuse
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "https://example-tennis-club.example/privacy", "/\\t/evil.example"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("privacyUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Pattern"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPrivacyUrlLongerThanTheLimit_whenChangingTheConfig_thenTheViolationCarriesSizeParams()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "https://example-tennis-club.example/privacy",
                                "/" + "p".repeat(500)))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("privacyUrl"))
                .andExpect(jsonPath("$.fieldErrors[0].code").value("validation.Size"))
                .andExpect(jsonPath("$.fieldErrors[0].params.min").value(0))
                .andExpect(jsonPath("$.fieldErrors[0].params.max").value(500));
    }

    @Test
    void whenReadingThePublicConfiguration_thenItNamesTheLanguagesThisImageCanWriteIn()
            throws Exception {
        // when / then — a client offers a choice from this rather than from a list of its own
        mockMvc.perform(get("/api/public/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.supportedLocales", containsInAnyOrder("de", "en")));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenANewAccountCredentialBeyondAWeek_whenChangingTheConfig_thenItIsRefusedByName()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "\"newAccountCredentialHours\": 168",
                                "\"newAccountCredentialHours\": 169"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("newAccountCredentialHours"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAPasswordResetCredentialBeyondAWeek_whenChangingTheConfig_thenItIsRefusedByName()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "\"passwordResetCredentialHours\": 24",
                                "\"passwordResetCredentialHours\": 169"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("passwordResetCredentialHours"));
    }

    @Test
    @WithMockUser(username = "admin", roles = "ADMIN")
    void givenAResetCodeLifetimeBeyondADay_whenChangingTheConfig_thenItIsRefusedByName()
            throws Exception {
        // when / then
        mockMvc.perform(put("/api/admin/config")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(configJson("Example Tennis Club").replace(
                                "\"passwordResetTokenMinutes\": 60",
                                "\"passwordResetTokenMinutes\": 1441"))
                        .with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:validation-failed"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("passwordResetTokenMinutes"));
    }

    private static String configJson(String clubName) {
        return """
                {"clubName": "%s", "primaryColor": "#004f2d", "accentColor": "#c8a415",
                 "logoUrl": "/branding/logo.svg", "imprintUrl": "https://example-tennis-club.example/imprint",
                 "privacyUrl": "https://example-tennis-club.example/privacy",
                 "defaultLocale": "de", "timeZone": "Europe/Berlin", "slotMinutes": 30,
                 "newAccountCredentialHours": 168, "passwordResetCredentialHours": 24,
                 "passwordResetTokenMinutes": 60, "bookingReminderHours": 24}
                """.formatted(clubName);
    }

    private static byte[] image(String format, int width, int height) {
        try {
            BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            if (!ImageIO.write(image, format, output)) {
                throw new IllegalStateException("The test image format is unavailable");
            }
            return output.toByteArray();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    @Test
    @WithMockUser(username = "boardadmin", roles = "ADMIN")
    void givenAnUploadWithoutItsPart_whenItIsRejected_thenTheProblemCarriesATypeTheDocumentAllows()
            throws Exception {
        // when / then
        mockMvc.perform(multipart(HttpMethod.PUT, "/api/admin/config/logo").with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("urn:courtside:error:missing-request-part"))
                .andExpect(jsonPath("$.violations[0].code").value("request.missingPart"))
                .andExpect(jsonPath("$.violations[0].params.part").value("file"));
    }
}
