package fikv.ariseth.dtos;

import com.fasterxml.jackson.annotation.JsonIgnore;

import javax.validation.constraints.NotNull;

public record UserRequestDTO(@NotNull String login,
                             @JsonIgnore
                             @NotNull String password,
                             @NotNull String email) {}
