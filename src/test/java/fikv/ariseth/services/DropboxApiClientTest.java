package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.web.client.HttpClientErrorException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

class DropboxApiClientTest {

	private final ObjectMapper mapper = new ObjectMapper();
	private final DropboxApiClient client = new DropboxApiClient(mapper);

	@Test
	void updateArgUsesRevStrictConflictAndNoAutorename() throws Exception {
		JsonNode arg = mapper.readTree(client.buildUploadArg("/V/Notatka.md", DropboxApiClient.WriteMode.update("015abc")));
		assertThat(arg.get("path").asText()).isEqualTo("/V/Notatka.md");
		assertThat(arg.get("mode").get(".tag").asText()).isEqualTo("update");
		assertThat(arg.get("mode").get("update").asText()).isEqualTo("015abc");
		assertThat(arg.get("autorename").asBoolean()).isFalse();
		assertThat(arg.get("strict_conflict").asBoolean()).isTrue();
		assertThat(arg.get("mute").asBoolean()).isFalse();
	}

	@Test
	void addArgAutorenames() throws Exception {
		JsonNode arg = mapper.readTree(client.buildUploadArg("/V/New.md", DropboxApiClient.WriteMode.add()));
		assertThat(arg.get("mode").asText()).isEqualTo("add");
		assertThat(arg.get("autorename").asBoolean()).isTrue();
		assertThat(arg.get("strict_conflict").asBoolean()).isTrue();
	}

	@Test
	void headerArgIsAsciiAndRoundTrips() throws Exception {
		String path = "/V/Czego się nauczyłem \"cytat\".md";
		String header = DropboxApiClient.headerSafe(client.buildUploadArg(path, DropboxApiClient.WriteMode.add()));
		assertThat(header.chars().allMatch(c -> c >= 0x20 && c <= 0x7e)).isTrue();
		assertThat(mapper.readTree(header).get("path").asText()).isEqualTo(path);
	}

	@Test
	void updateModeRequiresRev() {
		assertThatThrownBy(() -> DropboxApiClient.WriteMode.update(" ")).isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void translatesConflictAndMissingScope() {
		var conflict = HttpClientErrorException.create(
				org.springframework.http.HttpStatus.CONFLICT, "Conflict", new HttpHeaders(),
				"{\"error_summary\": \"path/conflict/file/..\", \"error\": {}}".getBytes(StandardCharsets.UTF_8),
				StandardCharsets.UTF_8);
		assertThat(client.translateWriteError(conflict)).isInstanceOf(DropboxApiClient.ConflictException.class);

		var scope = HttpClientErrorException.create(
				org.springframework.http.HttpStatus.UNAUTHORIZED, "Unauthorized", new HttpHeaders(),
				"{\"error_summary\": \"missing_scope/..\", \"error\": {\".tag\": \"missing_scope\"}}".getBytes(StandardCharsets.UTF_8),
				StandardCharsets.UTF_8);
		assertThat(client.translateWriteError(scope)).isInstanceOf(DropboxApiClient.MissingScopeException.class);

		var other = HttpClientErrorException.create(
				org.springframework.http.HttpStatus.CONFLICT, "Conflict", new HttpHeaders(),
				"{\"error_summary\": \"path/insufficient_space/..\"}".getBytes(StandardCharsets.UTF_8),
				StandardCharsets.UTF_8);
		assertThat(client.translateWriteError(other)).isInstanceOf(IllegalStateException.class);
	}
}
