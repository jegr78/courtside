package org.courtside.identity;

import org.courtside.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.SecurityFilterChain;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class SecurityFilterChainOrderTest extends AbstractIntegrationTest {

    @Autowired
    private FilterChainProxy proxy;

    @Test
    void whenTheChainIsBuilt_thenTheSessionFiltersRunBeforeAuthorityIsRead() {
        // given
        List<String> names = filterNames(sessionChain());

        // when / then — named before they are indexed: a filter that is not there answers -1, and
        // -1 comes before everything, so a missing anchor would make the order below pass by itself
        assertThat(names).contains("SecurityContextHolderFilter", "SecurityEpochFilter",
                "AbsoluteSessionLifetimeFilter", "AuthorizationFilter");
        assertThat(names.indexOf("SecurityContextHolderFilter"))
                .isLessThan(names.indexOf("AbsoluteSessionLifetimeFilter"));
        assertThat(names.indexOf("AbsoluteSessionLifetimeFilter"))
                .as("authority is read after this filter has had its say")
                .isLessThan(names.indexOf("AuthorizationFilter"));
    }

    @Test
    void whenTheChainsAreBuilt_thenOnlyTheSessionChainReadsTheSession() {
        // given
        List<SecurityFilterChain> chains = chains();

        // when
        List<SecurityFilterChain> others = chains.stream().filter(chain -> chain != sessionChain()).toList();

        // then
        assertThat(chains).as("the built files have a chain of their own").hasSize(2);
        assertThat(others).singleElement().satisfies(files -> assertThat(filterNames(files))
                .as("a built file is served without the filters that read or extend a session")
                .doesNotContain("SecurityEpochFilter", "AbsoluteSessionLifetimeFilter",
                        "InvalidSessionCookieFilter", "ConcurrentSessionFilter",
                        "UsernamePasswordAuthenticationFilter"));
    }

    private SecurityFilterChain sessionChain() {
        return chains().stream()
                .filter(chain -> filterNames(chain).contains("SecurityEpochFilter"))
                .findFirst()
                .orElseThrow(() -> new AssertionError("no chain reads the session"));
    }

    private List<SecurityFilterChain> chains() {
        return proxy.getFilterChains().stream().map(SecurityFilterChain.class::cast).toList();
    }

    private static List<String> filterNames(SecurityFilterChain chain) {
        return chain.getFilters().stream().map(filter -> filter.getClass().getSimpleName()).toList();
    }
}
