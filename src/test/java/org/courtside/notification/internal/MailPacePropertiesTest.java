package org.courtside.notification.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

class MailPacePropertiesTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(Binding.class, MailPace.class);

    @Test
    void whenNoSettingIsGiven_thenMailIsNotPaced() {
        // when / then
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(MailPace.class).interval()).isEmpty();
        });
    }

    @Test
    void givenTheEmptyValueComposePassesForAnUnsetVariable_whenTheInstanceStarts_thenMailIsNotPaced() {
        // given
        ApplicationContextRunner configured = runner.withPropertyValues("courtside.mail-pace.max-per-hour=");

        // when / then
        configured.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(MailPace.class).interval()).isEmpty();
        });
    }

    @Test
    void givenAHourlyLimit_whenTheInstanceStarts_thenHandoversAreSpacedEvenlyAcrossTheHour() {
        // given
        ApplicationContextRunner configured = runner.withPropertyValues("courtside.mail-pace.max-per-hour=150");

        // when / then
        configured.run(context ->
                assertThat(context.getBean(MailPace.class).interval()).contains(Duration.ofSeconds(24)));
    }

    @Test
    void givenALimitThatDoesNotDivideTheHour_whenTheIntervalIsDerived_thenItRoundsUpSoTheHourHoldsNoMore() {
        // given
        ApplicationContextRunner configured = runner.withPropertyValues("courtside.mail-pace.max-per-hour=7");

        // when / then
        configured.run(context ->
                assertThat(context.getBean(MailPace.class).interval())
                        .as("seven handovers spaced this far apart never fit eight into an hour")
                        .contains(Duration.ofMillis(514_286)));
    }

    @Test
    void givenTheFastestPaceThePassCanKeep_whenTheInstanceStarts_thenItIsAccepted() {
        // given
        ApplicationContextRunner configured = runner.withPropertyValues("courtside.mail-pace.max-per-hour=720");

        // when / then
        configured.run(context ->
                assertThat(context.getBean(MailPace.class).interval()).contains(Duration.ofSeconds(5)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "721", "many"})
    void givenALimitOutsideWhatCanBeKept_whenTheInstanceStarts_thenItRefusesToStart(String value) {
        // given
        ApplicationContextRunner configured = runner.withPropertyValues("courtside.mail-pace.max-per-hour=" + value);

        // when / then
        configured.run(context ->
                assertThat(context).as("max-per-hour=%s", value).hasFailed()
                        .getFailure().hasStackTraceContaining("courtside.mail-pace"));
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(MailPaceProperties.class)
    static class Binding {
    }
}
