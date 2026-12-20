package org.courtside.shared.web;

import org.courtside.shared.SecurityEventLog;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.jdbc.UncategorizedSQLException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotWritableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.method.annotation.ExceptionHandlerMethodResolver;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.apache.catalina.connector.ClientAbortException;
import org.apache.coyote.BadRequestException;
import org.apache.tomcat.util.http.fileupload.MultipartStream;
import org.apache.tomcat.util.http.fileupload.impl.IOFileUploadException;

import java.io.EOFException;
import java.io.IOException;
import java.lang.reflect.Method;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class SharedExceptionHandlerTest {

    @Test
    void whenPostgresRefusesAContendedLock_thenTheProblemIsAnActionableTemporaryFailure() {
        // given
        SharedExceptionHandler handler = handler();

        // when
        ResponseEntity<ProblemDetail> answer = handler.handleUncategorizedDatabaseFailure(
                new UncategorizedSQLException("query", "select for update",
                        new SQLException("lock timeout", "55P03")));

        // then
        ProblemDetail problem = answer.getBody();
        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:database-lock-unavailable");
        assertThat(problem.getProperties()).containsEntry("retryable", true);
        assertThat(answer.getHeaders().getFirst(HttpHeaders.RETRY_AFTER))
                .as("the browser repeats a busy read after the wait the server names")
                .isEqualTo("1");
    }

    @Test
    void whenALockIsRefusedThroughJpa_thenTheAnswerNamesTheSameWait() {
        // given
        SharedExceptionHandler handler = handler();

        // when
        ResponseEntity<ProblemDetail> answer = handler.handleUnavailableDatabaseLock(
                new PessimisticLockingFailureException("lock timeout"));

        // then
        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(answer.getBody().getType().toString())
                .isEqualTo("urn:courtside:error:database-lock-unavailable");
        assertThat(answer.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("1");
    }

    @Test
    void whenAnUncategorisedDatabaseFailureIsNotLockContention_thenItRemainsAnInternalFailure() {
        // given
        SharedExceptionHandler handler = handler();
        UncategorizedSQLException failure = new UncategorizedSQLException(
                "query", "select something", new SQLException("broken", "XX000"));

        // when
        ProblemDetail problem = handler.handleUncategorizedDatabaseFailure(failure).getBody();

        // then
        assertThat(problem.getStatus()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR.value());
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:internal-error");
        assertThat(problem.getTitle()).isEqualTo("Internal error");
        assertThat(problem.getDetail()).isEqualTo("This request could not be completed");
        assertThat(problem.toString()).doesNotContain("select something", "broken", "XX000");
    }

    // No known write path reaches this handler unclaimed.
    @Test
    void whenHandlingAnUntranslatedConstraintViolation_thenTheProblemDetailNamesItsOwnType() {
        // given
        SecurityEventLog securityEvents = mock(SecurityEventLog.class);
        SharedExceptionHandler handler = new SharedExceptionHandler(
                mock(ProblemTraceReference.class), securityEvents);

        // when
        ProblemDetail problem = handler.handleRejectedByTheDatabase(
                new DataIntegrityViolationException("some_constraint_nothing_recognises"));

        // then
        assertThat(problem.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:constraint-violation");
        verify(securityEvents).controlRefusedForCurrentAccount(
                SecurityEventLog.ControlRefusal.REQUEST_VALIDATION);
    }

    @Test
    @SuppressWarnings("unchecked")
    void givenAFieldErrorThatIsNotABeanValidationViolation_whenHandlingIt_thenAProblemDetailStillNamesTheField() {
        // given
        SharedExceptionHandler handler = handler();
        MethodArgumentNotValidException exception = FieldRejections.rejectionOf("page", null);

        // when
        ProblemDetail problem = handler.handleValidationFailure(exception);

        // then
        List<Map<String, Object>> fieldErrors =
                (List<Map<String, Object>>) problem.getProperties().get("fieldErrors");
        assertThat(fieldErrors).hasSize(1);
        assertThat(fieldErrors.getFirst())
                .containsEntry("field", "page")
                .containsEntry("code", "validation.rejected");
    }

    @Test
    void givenARejectionSpringRaisesInsideTheDispatcher_whenAnsweringIt_thenItCarriesTheStatusAndAType() {
        // given
        SecurityEventLog securityEvents = mock(SecurityEventLog.class);
        SharedExceptionHandler handler = new SharedExceptionHandler(
                mock(ProblemTraceReference.class), securityEvents);

        // when
        ResponseEntity<ProblemDetail> refused = handler.handleFrameworkRejection(
                new ServletRequestBindingException("a required header is missing"));
        ResponseEntity<ProblemDetail> unwritable = handler.handleFrameworkRejection(
                new HttpMessageNotWritableException("the answer cannot be serialised"));

        // then
        assertThat(refused.getStatusCode().value()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(refused.getBody().getType().toString())
                .isEqualTo("urn:courtside:error:request-rejected");
        assertThat(unwritable.getStatusCode().value())
                .isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR.value());
        assertThat(unwritable.getBody().getType().toString())
                .isEqualTo("urn:courtside:error:internal-error");
        verify(securityEvents).controlRefusedForCurrentAccount(
                SecurityEventLog.ControlRefusal.REQUEST_VALIDATION);
    }

    @Test
    void givenATransactionPastItsDeadline_whenAnsweringIt_thenItIsATypedServiceUnavailableWithoutTheCause() {
        // when
        ProblemDetail problem = handler().handleTransactionTimeout(
                new org.springframework.transaction.TransactionTimedOutException("Transaction timed out: deadline was Thu"));

        // then
        assertThat(problem.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value());
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:transaction-timeout");
        assertThat(problem.getDetail()).as("the framework's message names internals and never reaches a client")
                .doesNotContain("deadline was");
    }

    @Test
    void givenAnUploadAboveTheLimit_whenTheAdviceIsChosen_thenTheOversizeAnswerOutranksTheUnparseableOne() {
        // given
        ExceptionHandlerMethodResolver resolver = new ExceptionHandlerMethodResolver(SharedExceptionHandler.class);

        // when
        Method oversized = resolver.resolveMethodByThrowable(new MaxUploadSizeExceededException(1));
        Method unparseable = resolver.resolveMethodByThrowable(new MultipartException("no boundary"));

        // then
        assertThat(oversized).extracting(Method::getName).isEqualTo("handleOversizedUpload");
        assertThat(unparseable).extracting(Method::getName).isEqualTo("handleUnparseableMultipart");
    }

    @Test
    void givenAMultipartBodyThatCannotBeParsed_whenAnsweringIt_thenItIsABadRequestWithoutTheCause() {
        // when
        ProblemDetail problem = handler().handleUnparseableMultipart(
                new MultipartException("Failed to parse multipart servlet request"));

        // then
        assertThat(problem.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:malformed-request-body");
        assertThat(problem.getDetail()).as("the parser's message names internals and never reaches a client")
                .doesNotContain("multipart servlet");
    }

    @Test
    void givenAMultipartBodyTheServerCouldNotStore_whenAnsweringIt_thenItIsAServerFaultWithATraceReference() {
        // given
        ProblemTraceReference traceReference = mock(ProblemTraceReference.class);
        MultipartException failure = new MultipartException("Failed to parse multipart servlet request",
                new IOFileUploadException("Processing of multipart/form-data request failed. No space left on device",
                        new IOException("No space left on device")));

        // when
        ProblemDetail problem = new SharedExceptionHandler(traceReference,
                mock(org.courtside.shared.SecurityEventLog.class)).handleUnparseableMultipart(failure);

        // then
        assertThat(problem.getStatus()).as("a full disk is not the client's malformed request")
                .isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR.value());
        assertThat(problem.getType().toString()).isNotEqualTo("urn:courtside:error:malformed-request-body");
        verify(traceReference).addTo(problem);
    }

    @Test
    void givenAMultipartStreamThatBreaksOff_whenAnsweringIt_thenItStaysABadRequest() {
        // given
        MultipartException failure = new MultipartException("Failed to parse multipart servlet request",
                new IOFileUploadException("Processing of multipart/form-data request failed. Stream ended unexpectedly",
                        new MultipartStream.MalformedStreamException("Stream ended unexpectedly")));

        // when
        ProblemDetail problem = handler().handleUnparseableMultipart(failure);

        // then
        assertThat(problem.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST.value());
        assertThat(problem.getType().toString()).isEqualTo("urn:courtside:error:malformed-request-body");
    }

    @Test
    void givenAClientThatBreaksOffItsUpload_whenAnsweringIt_thenItStaysABadRequest() {
        // given
        MultipartException failure = new MultipartException("Failed to parse multipart servlet request",
                new IOFileUploadException("Processing of multipart/form-data request failed. null",
                        new ClientAbortException(new EOFException())));

        // when
        ProblemDetail problem = handler().handleUnparseableMultipart(failure);

        // then
        assertThat(problem.getStatus()).as("a client that hangs up is not a server fault")
                .isEqualTo(HttpStatus.BAD_REQUEST.value());
    }

    @Test
    void givenABodyWithABrokenChunkedEncoding_whenAnsweringIt_thenItStaysABadRequest() {
        // given
        MultipartException failure = new MultipartException("Failed to parse multipart servlet request",
                new BadRequestException("Invalid chunk header"));

        // when
        ProblemDetail problem = handler().handleUnparseableMultipart(failure);

        // then
        assertThat(problem.getStatus()).as("a framing error the client sent is not a server fault")
                .isEqualTo(HttpStatus.BAD_REQUEST.value());
    }

    private static SharedExceptionHandler handler() {
        return new SharedExceptionHandler(mock(ProblemTraceReference.class),
                mock(org.courtside.shared.SecurityEventLog.class));
    }
}
