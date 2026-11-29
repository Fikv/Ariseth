package fikv.ariseth.dtos;

import com.fasterxml.jackson.annotation.JsonProperty;

import javax.validation.constraints.NotNull;

public record UserRequestDTO(
		@NotNull String login,
		@JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
		@NotNull String password,
		@NotNull String email
) {}
