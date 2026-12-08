package fikv.ariseth.it;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

/** Isolation of notes and journal entries (needs a connected vault to create data). */
class IsolationVaultIT extends AbstractVaultIT {

	@Test
	void notes() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		connectVault(a, "/VaultA");
		long noteId = body(putAs(a, "/api/v1/journal/2026-01-15", Map.of("body", "A diary")).andExpect(status().isOk())
				.andReturn()).get("noteId").asLong();

		getAs(b, "/api/v1/notes").andExpect(jsonPath("$", hasSize(0)));
		getAs(b, "/api/v1/notes/" + noteId).andExpect(status().isNotFound());
		getAs(b, "/api/v1/notes/" + noteId + "/links").andExpect(status().isNotFound());
		putAs(b, "/api/v1/notes/" + noteId, Map.of("body", "hijacked", "baseRev", "x")).andExpect(status().isNotFound());
		getAs(b, "/api/v1/notes/search?q=diary").andExpect(jsonPath("$", hasSize(0)));
		// B's "delete all" must not wipe A's notes
		deleteAs(b, "/api/v1/notes").andExpect(status().isOk());

		getAs(a, "/api/v1/notes/" + noteId).andExpect(status().isOk()).andExpect(jsonPath("$.body").exists());
	}

	@Test
	void journalEntries() throws Exception {
		TestUser a = registerAndLogin();
		TestUser b = registerAndLogin();
		connectVault(a, "/VaultA");
		putAs(a, "/api/v1/journal/2026-01-15", Map.of("mood", 5, "body", "A diary")).andExpect(status().isOk());

		getAs(b, "/api/v1/journal/2026-01-15").andExpect(jsonPath("$.noteId").doesNotExist())
				.andExpect(jsonPath("$.body").value(""));
		getAs(b, "/api/v1/journal").andExpect(jsonPath("$", hasSize(0)));
		getAs(b, "/api/v1/journal/stats").andExpect(jsonPath("$.total").value(0));
		// B has no vault, so cannot write at all (and in particular not into A's entry)
		putAs(b, "/api/v1/journal/2026-01-15", Map.of("body", "hijacked")).andExpect(status().isConflict());

		// even with its own vault, B writes its own note and A's entry stays intact
		connectVault(b, "/VaultB");
		putAs(b, "/api/v1/journal/2026-01-15", Map.of("mood", 1, "body", "B diary")).andExpect(status().isOk());
		JsonNode aEntry = body(getAs(a, "/api/v1/journal/2026-01-15").andReturn());
		org.assertj.core.api.Assertions.assertThat(aEntry.get("body").asText()).isEqualTo("A diary");
		org.assertj.core.api.Assertions.assertThat(aEntry.get("mood").asInt()).isEqualTo(5);
	}
}
