package com.plotchain.auth;

import com.plotchain.associate.Associate;
import com.plotchain.associate.AssociateRole;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtServiceTest {

    private static final String SECRET = "test-secret-key-at-least-32-bytes-long-for-hs256";
    private static final String DEV_DEFAULT_SECRET =
        "dev-only-change-me-this-needs-to-be-at-least-32-bytes-long";

    @Test
    void generatesATokenThatRoundTripsAssociateIdAndRole() {
        JwtService jwtService = new JwtService(SECRET, 60);
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(AssociateRole.ADMIN);

        String token = jwtService.generateToken(associate);

        assertThat(jwtService.isTokenValid(token)).isTrue();
        assertThat(jwtService.extractAssociateId(token)).isEqualTo(associate.getId());
        assertThat(jwtService.extractRole(token)).isEqualTo(AssociateRole.ADMIN);
    }

    @Test
    void generateImpersonationToken_carriesImpersonatedByClaimAndTheSameIdleExpiryAsALogin() throws Exception {
        JwtService jwtService = new JwtService(SECRET, 60);
        Associate target = new Associate();
        target.setId(UUID.randomUUID());
        target.setRole(AssociateRole.ASSOCIATE);
        UUID adminId = UUID.randomUUID();

        String token = jwtService.generateImpersonationToken(target, adminId);

        assertThat(jwtService.extractAssociateId(token)).isEqualTo(target.getId());
        assertThat(jwtService.extractRole(token)).isEqualTo(AssociateRole.ASSOCIATE);
        assertThat(jwtService.authenticate(token)).isPresent();
        String payload = new String(java.util.Base64.getUrlDecoder().decode(token.split("\\.")[1]));
        com.fasterxml.jackson.databind.JsonNode json = new com.fasterxml.jackson.databind.ObjectMapper().readTree(payload);
        assertThat(json.get("impersonatedBy").asText()).isEqualTo(adminId.toString());
        assertThat(json.get("exp").asLong() - json.get("iat").asLong()).isEqualTo(3600);
    }

    private static com.fasterxml.jackson.databind.JsonNode payload(String token) throws Exception {
        String json = new String(java.util.Base64.getUrlDecoder().decode(token.split("\\.")[1]));
        return new com.fasterxml.jackson.databind.ObjectMapper().readTree(json);
    }

    @Test
    void refresh_reissuesAValidTokenWithTheSameSubjectRoleAndAFreshExpiry() throws Exception {
        JwtService jwtService = new JwtService(SECRET, 15);
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(AssociateRole.MANAGER);
        String token = jwtService.generateToken(associate);
        Thread.sleep(1100);

        String refreshed = jwtService.refresh(token).orElseThrow();

        assertThat(jwtService.extractAssociateId(refreshed)).isEqualTo(associate.getId());
        assertThat(jwtService.extractRole(refreshed)).isEqualTo(AssociateRole.MANAGER);
        assertThat(payload(refreshed).get("exp").asLong()).isGreaterThan(payload(token).get("exp").asLong());
        assertThat(payload(refreshed).get("exp").asLong() - payload(refreshed).get("iat").asLong()).isEqualTo(900);
        assertThat(payload(refreshed).has("impersonatedBy")).isFalse();
    }

    @Test
    void refresh_keepsTheImpersonatedByClaim() throws Exception {
        JwtService jwtService = new JwtService(SECRET, 15);
        Associate target = new Associate();
        target.setId(UUID.randomUUID());
        target.setRole(AssociateRole.ASSOCIATE);
        UUID adminId = UUID.randomUUID();

        String refreshed = jwtService.refresh(jwtService.generateImpersonationToken(target, adminId)).orElseThrow();

        assertThat(payload(refreshed).get("impersonatedBy").asText()).isEqualTo(adminId.toString());
    }

    @Test
    void refresh_rejectsAnExpiredOrForeignToken() throws InterruptedException {
        JwtService expiring = new JwtService(SECRET, 0);
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(AssociateRole.ASSOCIATE);
        String expired = expiring.generateToken(associate);
        Thread.sleep(1000);

        assertThat(expiring.refresh(expired)).isEmpty();
        String foreign = new JwtService("different-secret-key-at-least-32-bytes-long!!", 15).generateToken(associate);
        assertThat(new JwtService(SECRET, 15).refresh(foreign)).isEmpty();
        assertThat(new JwtService(SECRET, 15).refresh("not-a-jwt")).isEmpty();
    }

    @Test
    void rejectsATokenSignedWithADifferentSecret() {
        JwtService signer = new JwtService(SECRET, 60);
        JwtService verifier = new JwtService("different-secret-key-at-least-32-bytes-long!!", 60);
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(AssociateRole.ASSOCIATE);

        String token = signer.generateToken(associate);

        assertThat(verifier.isTokenValid(token)).isFalse();
    }

    @Test
    void rejectsAnExpiredToken() throws InterruptedException {
        JwtService jwtService = new JwtService(SECRET, 0);
        Associate associate = new Associate();
        associate.setId(UUID.randomUUID());
        associate.setRole(AssociateRole.ASSOCIATE);

        String token = jwtService.generateToken(associate);
        Thread.sleep(1000);

        assertThat(jwtService.isTokenValid(token)).isFalse();
    }

    @Test
    void refusesToStartWithTheDevDefaultSecretWhenNoProfileIsActive() {
        MockEnvironment environment = new MockEnvironment(); // no active profiles

        assertThatThrownBy(() -> new JwtService(DEV_DEFAULT_SECRET, 60, environment))
            .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void refusesToStartWithTheDevDefaultSecretUnderAnUnrelatedProfile() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("staging");

        assertThatThrownBy(() -> new JwtService(DEV_DEFAULT_SECRET, 60, environment))
            .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void allowsTheDevDefaultSecretUnderTheDevProfile() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("dev");

        assertThatCode(() -> new JwtService(DEV_DEFAULT_SECRET, 60, environment))
            .doesNotThrowAnyException();
    }

    @Test
    void allowsTheDevDefaultSecretUnderTheTestProfile() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("test");

        assertThatCode(() -> new JwtService(DEV_DEFAULT_SECRET, 60, environment))
            .doesNotThrowAnyException();
    }

    @Test
    void allowsANonDefaultSecretWithNoActiveProfile() {
        MockEnvironment environment = new MockEnvironment(); // no active profiles

        assertThatCode(() -> new JwtService(SECRET, 60, environment))
            .doesNotThrowAnyException();
    }
}
