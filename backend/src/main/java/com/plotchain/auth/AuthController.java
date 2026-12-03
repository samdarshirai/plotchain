package com.plotchain.auth;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class AuthController {

    private static final String BEARER_PREFIX = "Bearer ";

    private final AuthService authService;
    private final JwtService jwtService;

    public AuthController(AuthService authService, JwtService jwtService) {
        this.authService = authService;
        this.jwtService = jwtService;
    }

    @PostMapping("/api/auth/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    // Sliding session: the browser calls this while the user is active, so a token only expires
    // after jwt.expiration-minutes (15) of inactivity. SecurityConfig requires an authenticated
    // caller, so a suspended associate's token is already rejected before it gets here.
    @PostMapping("/api/auth/refresh")
    public ResponseEntity<Map<String, String>> refresh(@RequestHeader("Authorization") String authorization) {
        if (!authorization.startsWith(BEARER_PREFIX)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return jwtService.refresh(authorization.substring(BEARER_PREFIX.length()))
            .map(token -> ResponseEntity.ok(Map.of("token", token)))
            .orElseGet(() -> ResponseEntity.status(HttpStatus.UNAUTHORIZED).build());
    }
}
