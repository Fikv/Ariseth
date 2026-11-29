package fikv.ariseth.controllers;

import fikv.ariseth.dtos.LoginResponse;
import fikv.ariseth.dtos.UserRequestDTO;
import fikv.ariseth.dtos.UserResponse;
import org.springframework.web.bind.annotation.*;

import java.util.List;

import fikv.ariseth.entities.User;
import fikv.ariseth.services.UserService;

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

	@GetMapping("/{id}")
	public User getById(@PathVariable Long id) {
		return userService.getById(id);
	}

	@GetMapping
	public List<User> getAll() {
		return userService.getAll();
	}

	@PutMapping("/{id}")
	public User update(@PathVariable Long id, @RequestBody User user) {
		return userService.update(id, user);
	}

	@DeleteMapping("/{id}")
	public void delete(@PathVariable Long id) {
		userService.delete(id);
	}
}