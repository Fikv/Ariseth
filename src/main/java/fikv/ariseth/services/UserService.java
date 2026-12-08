package fikv.ariseth.services;

import fikv.ariseth.dtos.LoginResponse;
import fikv.ariseth.entities.User;
import fikv.ariseth.dtos.UserRequestDTO;

public interface UserService {

	User create(UserRequestDTO user);

	LoginResponse verify(UserRequestDTO userRequestDTO);
}
