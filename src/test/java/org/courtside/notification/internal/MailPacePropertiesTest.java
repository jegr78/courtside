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
    void givenNoSetting_whenTheInstanceStarts_thenMailIsNotPaced() {
        // when / then
        runner.run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(MailPace.class).interval()).isEmpty();
        });
    }

    @Test
    void givenTheEmptyValueComposePassesForAnUnsetVariable_whenTheInstanceStarts_thenMailIsNotPaced() {
        // when / then
        runner.withPropertyValues("courtside.mail-pace.max-per-hour=").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getBean(MailPace.class).interval()).isEmpty();
        });
    }

    @Test
    void givenAHourlyLimit_whenTheInstanceStarts_thenHandoversAreSpacedEvenlyAcrossTheHour() {
        // when / then
        runner.withPropertyValues("courtside.mail-pace.max-per-hour=150").run(context ->
                assertThat(context.getBean(MailPace.class).interval()).contains(Duration.ofSeconds(24)));
    }

    @Test
    void givenALimitThatDoesNotDivideTheHour_whenTheIntervalIsDerived_thenItRoundsUpSoTheHourHoldsNoMore() {
        // when / then
        runner.withPropertyValues("courtside.mail-pace.max-per-hour=7").run(context ->
                assertThat(context.getBean(MailPace.class).interval())
                        .as("seven handovers spaced this far apart never fit eight into an hour")
                        .contains(Duration.ofMillis(514_286)));
    }

    @Test
    void givenTheFastestPaceThePassCanKeep_whenTheInstanceStarts_thenItIsAccepted() {
        // when / then
        runner.withPropertyValues("courtside.mail-pace.max-per-hour=720").run(context ->
                assertThat(context.getBean(MailPace.class).interval()).contains(Duration.ofSeconds(5)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "721", "many"})
    void givenALimitOutsideWhatCanBeKept_whenTheInstanceStarts_thenItRefusesToStart(String value) {
        // when / then
        runner.withPropertyValues("courtside.mail-pace.max-per-hour=" + value).run(context ->
                assertThat(context).as("max-per-hour=%s", value).hasFailed()
                        .getFailure().hasStackTraceContaining("courtside.mail-pace"));
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(MailPaceProperties.class)
    static class Binding {
    }
}
