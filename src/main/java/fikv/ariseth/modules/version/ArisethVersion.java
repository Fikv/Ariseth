package fikv.ariseth.modules.version;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The running Ariseth version, from property {@code ariseth.version}. The property is filled from the
 * Gradle {@code version} by processResources filtering, so it is correct in bootJar, bootRun and
 * {@code @SpringBootTest} (which reads build/resources/main).
 */
@Component
public class ArisethVersion {

	/** Used when the property is missing or was not filtered (e.g. resources run straight from an IDE). */
	public static final String FALLBACK = "0.0.0";

	private final String value;

	public ArisethVersion(@Value("${ariseth.version:" + FALLBACK + "}") String value) {
		this.value = value == null || value.isBlank() || value.contains("@") ? FALLBACK : value.trim();
	}

	public String value() {
		return value;
	}

	@Override
	public String toString() {
		return value;
	}
}
