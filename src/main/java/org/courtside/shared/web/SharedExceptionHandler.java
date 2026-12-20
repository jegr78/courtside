package org.courtside.shared.web;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.persistence.PessimisticLockException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.courtside.shared.DuplicateItemException;
import org.courtside.shared.SecurityEventLog;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.exc.UnrecognizedPropertyException;
import org.slf4j.event.Level;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.orm.jpa.JpaSystemException;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.TransactionTimedOutException;
import org.springframework.jdbc.UncategorizedSQLException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.beans.ConversionNotSupportedException;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.converter.HttpMessageNotWritableException;
import org.springframework.validation.method.MethodValidationException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.MissingPathVariableException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

// Ahead of Boot's problemdetails fallback, behind the module advices.
@Slf4j
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE + 1000)
@RequiredArgsConstructor
class SharedExceptionHandler {

    private final ProblemTraceReference traceReference;
    private final SecurityEventLog securityEvents;

    // An allowlist: anything else a constraint carries must not reach a client.
    private static final Map<String, Set<String>> ALLOWED_PARAMS_BY_CONSTRAINT = Map.of(
            "Size", Set.of("min", "max"),
            "Min", Set.of("value"),
            "Max", Set.of("value"));

    @ExceptionHandler({PessimisticLockException.class, PessimisticLockingFailureException.class})
    ResponseEntity<ProblemDetail> handleUnavailableDatabaseLock(Exception exception) {
        ProblemDetail problem = unavailableDatabaseLock();
        logAnswered(problem, exception);
        return unavailableDatabaseLockAnswer(problem);
    }

    @ExceptionHandler(QueryTimeoutException.class)
    ProblemDetail handleStatementTimeout(QueryTimeoutException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "The request took longer than this instance allows; ask for less at once");
        problem.setType(URI.create("urn:courtside:error:statement-timeout"));
        problem.setTitle("Statement timed out");
        problem.setProperty("retryable", false);
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(TransactionTimedOutException.class)
    ProblemDetail handleTransactionTimeout(TransactionTimedOutException exception) {
        ProblemDetail problem = transactionTimeout();
        logAnswered(problem, exception);
        return problem;
    }

    // Hibernate enforces the same deadline itself on find, flush and commit, and only says so in its message.
    @ExceptionHandler({JpaSystemException.class, TransactionSystemException.class,
            org.hibernate.TransactionException.class})
    ProblemDetail handleJpaFailure(RuntimeException exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof org.hibernate.TransactionException
                    && String.valueOf(cause.getMessage()).contains("timeout expired")) {
                ProblemDetail problem = transactionTimeout();
                logAnswered(problem, exception);
                return problem;
            }
        }
        ProblemDetail problem = ContainerErrorController.problemFor(HttpStatus.INTERNAL_SERVER_ERROR);
        logAnswered(problem, exception);
        return problem;
    }

    private ProblemDetail transactionTimeout() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "The request took longer than this instance allows; the work that ran out of time was rolled back");
        problem.setType(URI.create("urn:courtside:error:transaction-timeout"));
        problem.setTitle("Transaction timed out");
        problem.setProperty("retryable", true);
        return problem;
    }

    @ExceptionHandler(UncategorizedSQLException.class)
    ResponseEntity<ProblemDetail> handleUncategorizedDatabaseFailure(UncategorizedSQLException exception) {
        if ("55P03".equals(exception.getSQLException().getSQLState())) {
            ProblemDetail problem = unavailableDatabaseLock();
            logAnswered(problem, exception);
            return unavailableDatabaseLockAnswer(problem);
        }
        ProblemDetail problem = ContainerErrorController.problemFor(HttpStatus.INTERNAL_SERVER_ERROR);
        logAnswered(problem, exception);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(problem);
    }

    private static ResponseEntity<ProblemDetail> unavailableDatabaseLockAnswer(ProblemDetail problem) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, "1")
                .body(problem);
    }

    private ProblemDetail unavailableDatabaseLock() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.SERVICE_UNAVAILABLE,
                "The database is busy with another change; retry the request");
        problem.setType(URI.create("urn:courtside:error:database-lock-unavailable"));
        problem.setTitle("Database lock unavailable");
        problem.setProperty("retryable", true);
        return problem;
    }

    // Only for a violation nothing upstream recognised.
    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail handleRejectedByTheDatabase(DataIntegrityViolationException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request conflicts with a database constraint");
        problem.setType(URI.create("urn:courtside:error:constraint-violation"));
        problem.setTitle("Constraint violation");
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(OptimisticLockingFailureException.class)
    ProblemDetail handleLostUpdate(OptimisticLockingFailureException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.CONFLICT, "Somebody changed this record while it was being edited");
        problem.setType(URI.create("urn:courtside:error:concurrent-modification"));
        problem.setTitle("Concurrent modification");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.concurrentModification",
                "params", Map.of())));
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail handleValidationFailure(MethodArgumentNotValidException exception) {
        refusedByValidation();
        List<Map<String, Object>> fieldErrors = exception.getBindingResult().getFieldErrors().stream()
                .map(SharedExceptionHandler::toMap)
                .toList();
        ProblemDetail problem = validationFailed(fieldErrors);
        logAnswered(problem, fieldsOf(fieldErrors));
        return problem;
    }

    @ExceptionHandler(ConstraintViolationException.class)
    ProblemDetail handleMethodValidationFailure(ConstraintViolationException exception) {
        refusedByValidation();
        List<Map<String, Object>> fieldErrors = exception.getConstraintViolations().stream()
                .map(violation -> toMap(lastPathNode(violation), violation))
                .toList();
        ProblemDetail problem = validationFailed(fieldErrors);
        logAnswered(problem, fieldsOf(fieldErrors));
        return problem;
    }

    private static ProblemDetail validationFailed(List<Map<String, Object>> fieldErrors) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request does not pass validation");
        problem.setType(URI.create("urn:courtside:error:validation-failed"));
        problem.setTitle("Validation failed");
        problem.setProperty("fieldErrors", fieldErrors);
        return problem;
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ProblemDetail handleParameterTypeMismatch(MethodArgumentTypeMismatchException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "One of the request's parameters is not valid");
        problem.setType(URI.create("urn:courtside:error:parameter-type-mismatch"));
        problem.setTitle("Parameter type mismatch");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.parameterTypeMismatch",
                "params", Map.of("parameter", exception.getName()))));
        logAnswered(problem, List.of(exception.getName()));
        return problem;
    }

    // Jackson records the property path as a mismatch unwinds.
    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail handleUnreadableBody(HttpMessageNotReadableException exception) {
        refusedByValidation();
        String field = mismatchedField(exception);
        if (field == null) {
            ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                    HttpStatus.BAD_REQUEST, "The request body could not be parsed");
            problem.setType(URI.create("urn:courtside:error:malformed-request-body"));
            problem.setTitle("Malformed request body");
            logAnswered(problem, exception);
            return problem;
        }

        ProblemDetail problem = validationFailed(List.of(
                Map.of("field", field, "code", codeFor(exception.getCause()), "params", Map.of())));
        logAnswered(problem, List.of(field));
        return problem;
    }

    // A field nobody declared holds no value of the wrong type; it holds no value at all.
    private static String codeFor(Throwable cause) {
        return switch (cause) {
            case DuplicateItemException duplicate -> "validation.NoDuplicates";
            case UnrecognizedPropertyException undeclared -> "validation.UnknownField";
            case null, default -> "validation.TypeMismatch";
        };
    }

    private static final int LONGEST_NAME_WORTH_REPEATING = 60;

    // A name this API does not define is the caller's own text, so it goes back bounded.
    private static String shortened(String name) {
        return name.length() <= LONGEST_NAME_WORTH_REPEATING
                ? name : name.substring(0, LONGEST_NAME_WORTH_REPEATING) + "…";
    }

    // The keys of an additionalProperties object are whatever the caller sent.
    private static final Pattern A_NAME_THIS_API_DEFINES = Pattern.compile("[A-Za-z0-9_-]{1,40}");

    private static String mismatchedField(HttpMessageNotReadableException exception) {
        if (!(exception.getCause() instanceof JacksonException mismatch)) {
            return null;
        }
        StringBuilder field = new StringBuilder();
        for (JacksonException.Reference reference : mismatch.getPath()) {
            // Bean Validation names the same field "participants[0].personId".
            if (reference.getIndex() >= 0) {
                field.append('[').append(reference.getIndex()).append(']');
                continue;
            }
            String name = reference.getPropertyName();
            if (name == null) {
                continue;
            }
            if (reference.from() instanceof Map<?, ?> && !A_NAME_THIS_API_DEFINES.matcher(name).matches()) {
                break;
            }
            if (!field.isEmpty()) {
                field.append('.');
            }
            field.append(shortened(name));
        }
        return field.isEmpty() ? null : field.toString();
    }

    // RFC 9110 §15.5.6 makes Allow mandatory on a 405, and getHeaders() already carries it.
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<ProblemDetail> handleUnsupportedMethod(HttpRequestMethodNotSupportedException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.METHOD_NOT_ALLOWED, "This HTTP method is not supported for this resource");
        problem.setType(URI.create("urn:courtside:error:method-not-supported"));
        problem.setTitle("Method not allowed");
        logAnswered(problem, exception);
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
                .headers(exception.getHeaders())
                .body(problem);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    ProblemDetail handleUnknownResource(NoResourceFoundException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.NOT_FOUND, "No resource exists at this address");
        problem.setType(URI.create("urn:courtside:error:unmapped-path"));
        problem.setTitle("Unmapped path");
        logAnswered(problem, exception);
        return problem;
    }

    // Spring answers a rejection it raises inside the dispatcher itself, and its ProblemDetail
    // carries no type. These are the ones no other handler here claims.
    @ExceptionHandler({ConversionNotSupportedException.class, ErrorResponseException.class,
            HandlerMethodValidationException.class, HttpMessageNotWritableException.class,
            MethodValidationException.class, MissingPathVariableException.class,
            ServletRequestBindingException.class, TypeMismatchException.class})
    ResponseEntity<ProblemDetail> handleFrameworkRejection(Exception exception) {
        HttpStatus status = exception instanceof ErrorResponse response
                ? ContainerErrorController.resolve(response.getStatusCode().value())
                : HttpStatus.INTERNAL_SERVER_ERROR;
        if (status == HttpStatus.BAD_REQUEST) {
            refusedByValidation();
        }
        ProblemDetail problem = ContainerErrorController.problemFor(status);
        logAnswered(problem, exception);
        return ResponseEntity.status(status).body(problem);
    }

    @ExceptionHandler(MissingServletRequestPartException.class)
    ProblemDetail handleMissingPart(MissingServletRequestPartException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request does not carry the part this endpoint reads");
        problem.setType(URI.create("urn:courtside:error:missing-request-part"));
        problem.setTitle("Missing request part");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.missingPart",
                "params", Map.of("part", exception.getRequestPartName()))));
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ProblemDetail handleOversizedUpload(MaxUploadSizeExceededException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.PAYLOAD_TOO_LARGE, "The upload is larger than this instance accepts");
        problem.setType(URI.create("urn:courtside:error:payload-too-large"));
        problem.setTitle("Payload too large");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.uploadTooLarge",
                "params", Map.of("maxBytes", exception.getMaxUploadSize()))));
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(MultipartException.class)
    ProblemDetail handleUnparseableMultipart(MultipartException exception) {
        if (Multipart.failedOnTheServer(exception)) {
            ProblemDetail problem = ContainerErrorController.problemFor(HttpStatus.INTERNAL_SERVER_ERROR);
            logAnswered(problem, exception);
            return problem;
        }
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request body could not be parsed");
        problem.setType(URI.create("urn:courtside:error:malformed-request-body"));
        problem.setTitle("Malformed request body");
        logAnswered(problem, exception);
        return problem;
    }

    // getHeaders() carries Accept, as it carries Allow above.
    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    ResponseEntity<ProblemDetail> handleUnsupportedMediaType(HttpMediaTypeNotSupportedException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNSUPPORTED_MEDIA_TYPE, "This endpoint does not accept the request's content type");
        problem.setType(URI.create("urn:courtside:error:unsupported-media-type"));
        problem.setTitle("Unsupported media type");
        logAnswered(problem, exception);
        return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
                .headers(exception.getHeaders())
                .body(problem);
    }

    @ExceptionHandler(HttpMediaTypeNotAcceptableException.class)
    ProblemDetail handleNotAcceptable(HttpMediaTypeNotAcceptableException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.NOT_ACCEPTABLE, "This endpoint cannot produce a representation the request accepts");
        problem.setType(URI.create("urn:courtside:error:not-acceptable"));
        problem.setTitle("Not acceptable");
        logAnswered(problem, exception);
        return problem;
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    ProblemDetail handleMissingParameter(MissingServletRequestParameterException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "A required request parameter is missing");
        problem.setType(URI.create("urn:courtside:error:missing-parameter"));
        problem.setTitle("Missing parameter");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.missingParameter",
                "params", Map.of("parameter", exception.getParameterName()))));
        logAnswered(problem, List.of(exception.getParameterName()));
        return problem;
    }

    @ExceptionHandler(EmptyParameterException.class)
    ProblemDetail handleEmptyParameter(EmptyParameterException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "A request parameter was sent without a value");
        problem.setType(URI.create("urn:courtside:error:empty-parameter"));
        problem.setTitle("Empty parameter");
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.emptyParameter",
                "params", Map.of("parameter", exception.getParameterName()))));
        logAnswered(problem, List.of(exception.getParameterName()));
        return problem;
    }

    @ExceptionHandler(UndeclaredParameterException.class)
    ProblemDetail handleUndeclaredParameter(UndeclaredParameterException exception) {
        refusedByValidation();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request states a parameter this operation does not declare");
        problem.setType(URI.create("urn:courtside:error:undeclared-parameter"));
        problem.setTitle("Undeclared parameter");
        String name = exception.getParameterName();
        if (!A_NAME_THIS_API_DEFINES.matcher(name).matches()) {
            logAnswered(problem, List.of());
            return problem;
        }
        problem.setProperty("violations", List.of(Map.of(
                "code", "request.undeclaredParameter",
                "params", Map.of("parameter", name))));
        logAnswered(problem, List.of(name));
        return problem;
    }

    private static Map<String, Object> toMap(FieldError error) {
        if (!error.contains(ConstraintViolation.class)) {
            // A Validator's rejection carries its own code.
            String code = error.getCode();
            return Map.of("field", error.getField(),
                    "code", code == null ? "validation.rejected" : "validation." + code,
                    "params", Map.of());
        }

        ConstraintViolation<?> violation = error.unwrap(ConstraintViolation.class);
        return toMap(error.getField(), violation);
    }

    private static String lastPathNode(ConstraintViolation<?> violation) {
        String field = null;
        for (jakarta.validation.Path.Node node : violation.getPropertyPath()) {
            field = node.getName();
        }
        return field == null ? "request" : field;
    }

    private static Map<String, Object> toMap(String field, ConstraintViolation<?> violation) {
        String constraintName = violation.getConstraintDescriptor().getAnnotation()
                .annotationType().getSimpleName();
        Map<String, Object> attributes = violation.getConstraintDescriptor().getAttributes();
        Set<String> allowedParams = ALLOWED_PARAMS_BY_CONSTRAINT.getOrDefault(constraintName, Set.of());

        Map<String, Object> params = new LinkedHashMap<>();
        allowedParams.forEach(name -> params.put(name, attributes.get(name)));

        // An unbounded minItems generates @Size(min = 1) with max = Integer.MAX_VALUE.
        if ("Size".equals(constraintName) && Integer.valueOf(Integer.MAX_VALUE).equals(params.get("max"))) {
            params.remove("max");
            return Map.of(
                    "field", field,
                    "code", "validation.SizeAtLeast",
                    "params", params);
        }

        return Map.of(
                "field", field,
                "code", "validation." + constraintName,
                "params", params);
    }

    // Never the exception: its message embeds the rejected value, a password on some endpoints.
    // A 5xx is an incident, so its line carries the exception; a refusal's would only repeat the request.
    private void logAnswered(ProblemDetail problem, Exception exception) {
        traceReference.addTo(problem);
        HttpStatusCode status = HttpStatusCode.valueOf(problem.getStatus());
        if (status.is5xxServerError()) {
            log.warn("Answering {} for {}", status, problem.getType(), exception);
            return;
        }
        Level level = status.value() == HttpStatus.CONFLICT.value() ? Level.INFO : Level.DEBUG;
        log.atLevel(level).log("Answering {} for {}", status, problem.getType());
    }

    private void logAnswered(ProblemDetail problem, List<String> fields) {
        traceReference.addTo(problem);
        log.debug("Answering {} for {}: {}",
                HttpStatusCode.valueOf(problem.getStatus()), problem.getType(), fields);
    }

    private static List<String> fieldsOf(List<Map<String, Object>> fieldErrors) {
        return fieldErrors.stream().map(error -> (String) error.get("field")).toList();
    }

    private void refusedByValidation() {
        securityEvents.controlRefusedForCurrentAccount(SecurityEventLog.ControlRefusal.REQUEST_VALIDATION);
    }
}
