package fikv.ariseth.it;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

/** Journal flows that need a connected (mocked) Dropbox vault. */
class JournalVaultIT extends AbstractVaultIT {

	@Test
	void saveCreatesThenUpdatesEntryAndParsesFrontmatter() throws Exception {
		TestUser u = registerAndLogin();
		connectVault(u, "/Vault");

		JsonNode created = body(putAs(u, "/api/v1/journal/2026-01-15",
				Map.of("mood", 4, "energy", 2, "tags", List.of("work", "gym"), "gratitude", List.of("coffee"), "body", "Good day"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.mood").value(4))
				.andExpect(jsonPath("$.energy").value(2))
				.andExpect(jsonPath("$.tags", contains("work", "gym")))
				.andExpect(jsonPath("$.gratitude", contains("coffee")))
				.andExpect(jsonPath("$.body").value("Good day"))
				.andExpect(jsonPath("$.noteId").isNumber())
				.andReturn());
		String rev = created.get("rev").asText();

		getAs(u, "/api/v1/journal/2026-01-15").andExpect(jsonPath("$.mood").value(4))
				.andExpect(jsonPath("$.tags", contains("work", "gym")))
				.andExpect(jsonPath("$.body").value("Good day"))
				.andExpect(jsonPath("$.noteId").value(created.get("noteId").asLong()));

		// the note lives at {vault}/Dziennik/{date}.md
		getAs(u, "/api/v1/notes/" + created.get("noteId").asLong()).andExpect(status().isOk())
				.andExpect(jsonPath("$.path").value("/Vault/Dziennik/2026-01-15.md"));

		// update the same day: same note, new content
		putAs(u, "/api/v1/journal/2026-01-15",
				Map.of("mood", 5, "tags", List.of("rest"), "body", "Better", "baseRev", rev))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.noteId").value(created.get("noteId").asLong()))
				.andExpect(jsonPath("$.mood").value(5))
				.andExpect(jsonPath("$.tags", contains("rest")));

		getAs(u, "/api/v1/journal").andExpect(jsonPath("$", hasSize(1)))
				.andExpect(jsonPath("$[0].date").value("2026-01-15"))
				.andExpect(jsonPath("$[0].mood").value(5));
		getAs(u, "/api/v1/journal?from=2026-02-01").andExpect(jsonPath("$", hasSize(0)));
	}

	@Test
	void stats() throws Exception {
		TestUser u = registerAndLogin();
		getAs(u, "/api/v1/journal/stats").andExpect(status().isOk())
				.andExpect(jsonPath("$.streak").value(0))
				.andExpect(jsonPath("$.total").value(0))
				.andExpect(jsonPath("$.moodSeries", hasSize(30)));

		connectVault(u, "/Vault");
		LocalDate today = LocalDate.now();
		putAs(u, "/api/v1/journal/" + today, Map.of("mood", 3, "body", "t")).andExpect(status().isOk());
		putAs(u, "/api/v1/journal/" + today.minusDays(1), Map.of("mood", 5, "body", "y")).andExpect(status().isOk());
		putAs(u, "/api/v1/journal/" + today.minusDays(5), Map.of("body", "old")).andExpect(status().isOk());

		getAs(u, "/api/v1/journal/stats").andExpect(status().isOk())
				.andExpect(jsonPath("$.streak").value(2))
				.andExpect(jsonPath("$.longestStreak").value(2))
				.andExpect(jsonPath("$.total").value(3))
				.andExpect(jsonPath("$.moodSeries[29].date").value(today.toString()))
				.andExpect(jsonPath("$.moodSeries[29].mood").value(3))
				.andExpect(jsonPath("$.moodSeries[28].mood").value(5))
				.andExpect(jsonPath("$.moodSeries[27].mood").doesNotExist());
	}
}
