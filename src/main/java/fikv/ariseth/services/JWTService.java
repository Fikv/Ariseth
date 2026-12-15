package fikv.ariseth.services;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.UnsupportedJwtException;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.stereotype.Service;

import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Function;

@Service
public class JWTService {
    String secret = "";

    public JWTService(@Value("${ariseth.jwt.secret:}") String configured) {
        if (configured != null && Base64.getDecoder().decode(configured.trim()).length >= 32) {
            secret = configured.trim();
            return;
        }
        try {
            KeyGenerator keyGenerator = KeyGenerator.getInstance("HmacSHA256");
            SecretKey sk = keyGenerator.generateKey();
            secret = Base64.getEncoder().encodeToString(sk.getEncoded());
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException(e);
        }
    }

    public String generateToken(String login) {
        Map<String, Object> claims = new HashMap<>();
        return Jwts.builder()
                .claims()
                .add(claims)
                .subject(login)
                .issuedAt(new Date(System.currentTimeMillis()))
                .expiration(new Date(System.currentTimeMillis() + 10L * 60 * 60 * 1000))
                .and()
                .signWith(getKey())
                .compact();

    }

    public String generateOAuthState(String login) {
        Map<String, Object> claims = new HashMap<>();
        claims.put("purpose", "dropbox_oauth");
        return Jwts.builder()
                .claims()
                .add(claims)
                .subject(login)
                .issuedAt(new Date(System.currentTimeMillis()))
                .expiration(new Date(System.currentTimeMillis() + 10L * 60 * 1000))
                .and()
                .signWith(getKey())
                .compact();
    }

    public String extractOAuthLogin(String state) {
        Claims claims = extractAllClaims(state);
        Object purpose = claims.get("purpose");
        if (!"dropbox_oauth".equals(purpose)) {
            throw new IllegalArgumentException("Invalid OAuth state");
        }
        if (claims.getExpiration().before(new Date())) {
            throw new IllegalArgumentException("OAuth state expired");
        }
        return claims.getSubject();
    }

    /** Claim naming what a purpose-scoped token may be used for; session tokens never carry it. */
    public static final String PURPOSE_CLAIM = "purpose";
    public static final String MODULE_UI_PURPOSE = "module_ui";
    public static final String MODULE_CLAIM = "mod";

    /**
     * Module UI ticket (docs/modules/security-model.md): purpose=module_ui, sub=login, mod=module id,
     * expiring at {@code expiresAt}. Only accepted on /modules/**, never as a session token.
     */
    public String generateModuleTicket(String login, String moduleId, Date expiresAt) {
        Map<String, Object> claims = new HashMap<>();
        claims.put(PURPOSE_CLAIM, MODULE_UI_PURPOSE);
        claims.put(MODULE_CLAIM, moduleId);
        return Jwts.builder()
                .claims()
                .add(claims)
                .subject(login)
                .issuedAt(new Date(System.currentTimeMillis()))
                .expiration(expiresAt)
                .and()
                .signWith(getKey())
                .compact();
    }

    /** Verified claims of any token signed with our key; throws JwtException when invalid or expired. */
    public Claims parseVerifiedClaims(String token) {
        return extractAllClaims(token);
    }

    /**
     * Subject of a session token. Purpose-scoped tokens (module UI tickets, OAuth state) are rejected so
     * they can never authenticate /api/** requests.
     */
    public String extractSessionUserName(String token) {
        Claims claims = extractAllClaims(token);
        if (claims.get(PURPOSE_CLAIM) != null) {
            throw new UnsupportedJwtException("Purpose-scoped token is not a session token");
        }
        return claims.getSubject();
    }

    /** Expiry of a valid token; throws JwtException when invalid or expired. */
    public Date extractExpirationDate(String token) {
        return extractExpiration(token);
    }

    private SecretKey getKey() {
        byte[] keyBytes = Decoders.BASE64.decode(secret);
        return Keys.hmacShaKeyFor(keyBytes);
    }

    public String extractUserName(String token) {
        return extractClaim(token, Claims::getSubject);
    }

    private <T> T extractClaim(String token, Function<Claims, T> claimResolver) {
        final Claims claims = extractAllClaims(token);
        return claimResolver.apply(claims);
    }

    private Claims extractAllClaims(String token) {
        return Jwts.parser()
                .verifyWith(getKey())
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public boolean validateToken(String token, UserDetails userDetails) {
        final String userName = extractUserName(token);
        return (userName.equals(userDetails.getUsername()) && !isTokenExpired(token));
    }

    private boolean isTokenExpired(String token) {
        return extractExpiration(token).before(new Date());
    }

    private Date extractExpiration(String token) {
        return extractClaim(token, Claims::getExpiration);
    }

}
