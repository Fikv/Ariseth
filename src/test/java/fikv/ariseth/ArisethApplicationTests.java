package fikv.ariseth;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;

@SpringBootTest(properties = "spring.liquibase.enabled=false")
// needs a real Postgres (DB_URL etc.); skipped in a plain `gradlew test` without one
@EnabledIfEnvironmentVariable(named = "DB_URL", matches = ".+")
class ArisethApplicationTests {

	@Test
	void contextLoads() {
	}

}
