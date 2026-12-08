package fikv.ariseth.controllers;

import fikv.ariseth.dtos.LoginResponse;
import fikv.ariseth.dtos.UserRequestDTO;
import fikv.ariseth.dtos.UserResponse;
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

	public UserController(UserService userService) {
		this.userService = userService;
	}

	@PostMapping("/register")
	public UserResponse register(@RequestBody UserRequestDTO user) {
		User created = userService.create(user);
		return new UserResponse(created.getId(), created.getLogin(), created.getEmail());
	}

	@PostMapping("/login")
	public LoginResponse login(@RequestBody UserRequestDTO user) {
		return userService.verify(user);
	}
}