package fikv.ariseth.controllers;

import fikv.ariseth.dtos.LoginResponse;
import fikv.ariseth.dtos.UserRequestDTO;
import fikv.ariseth.dtos.UserResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.bind.annotation.*;

import fikv.ariseth.entities.User;
import fikv.ariseth.services.UserService;

/**
 * Only registration and login are exposed. User entities are never serialized: the former
 * list/get/update/delete endpoints were open to any authenticated user and leaked password hashes.
 */
@RestController
@RequestMapping("api/v1/users")
public class UserController {

	private final UserService userService;
	private final boolean registrationEnabled;

	public UserController(UserService userService,
			@Value("${ariseth.registration.enabled:false}") boolean registrationEnabled) {
		this.userService = userService;
		this.registrationEnabled = registrationEnabled;
	}

	@PostMapping("/register")
	public UserResponse register(@RequestBody UserRequestDTO user) {
		if (!registrationEnabled) {
			// personal instance: accounts are created only while REGISTRATION_ENABLED=true
			throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Registration is disabled");
		}
		User created = userService.create(user);
		return new UserResponse(created.getId(), created.getLogin(), created.getEmail());
	}

	@PostMapping("/login")
	public LoginResponse login(@RequestBody UserRequestDTO user) {
		return userService.verify(user);
	}
}