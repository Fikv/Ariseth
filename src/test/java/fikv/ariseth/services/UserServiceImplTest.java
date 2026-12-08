package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import fikv.ariseth.dtos.LoginResponse;
import fikv.ariseth.dtos.UserRequestDTO;
import fikv.ariseth.entities.User;
import fikv.ariseth.mappers.UserMapper;
import fikv.ariseth.repositories.UserRepository;

/** Complements UserServiceTest: password hashing details, duplicate users, login edge cases. */
@ExtendWith(MockitoExtension.class)
class UserServiceImplTest {

	@Mock private UserRepository userRepository;
	@Mock private UserMapper userMapper;
	@Mock private ApplicationContext applicationContext;
	@Mock private JWTService jwtService;

	private UserServiceImpl service;

	@BeforeEach
	void setUp() {
		service = new UserServiceImpl(userRepository, userMapper, applicationContext, jwtService);
		// bcrypt cost 14 takes ~1s per hash; a cheap encoder keeps the suite fast without changing what is asserted
		service.bCrypt = new BCryptPasswordEncoder(4);
	}

	@Test
	void createHashesPasswordBeforeMapping() {
		ArgumentCaptor<UserRequestDTO> cap = ArgumentCaptor.forClass(UserRequestDTO.class);
		User mapped = new User();
		when(userMapper.toEntity(cap.capture())).thenReturn(mapped);
		when(userRepository.save(mapped)).thenReturn(mapped);

		service.create(new UserRequestDTO("john", "s3cret", "j@x.pl"));

		UserRequestDTO passed = cap.getValue();
		assertThat(passed.password()).isNotEqualTo("s3cret").startsWith("$2");
		assertThat(service.bCrypt.matches("s3cret", passed.password())).isTrue();
		assertThat(passed.login()).isEqualTo("john");
		assertThat(passed.email()).isEqualTo("j@x.pl");
	}

	@Test
	void samePasswordGetsDifferentHashesBecauseOfSalt() {
		ArgumentCaptor<UserRequestDTO> cap = ArgumentCaptor.forClass(UserRequestDTO.class);
		when(userMapper.toEntity(cap.capture())).thenReturn(new User());
		when(userRepository.save(any())).thenReturn(new User());

		service.create(new UserRequestDTO("a", "same", "a@x.pl"));
		service.create(new UserRequestDTO("b", "same", "b@x.pl"));

		assertThat(cap.getAllValues().get(0).password()).isNotEqualTo(cap.getAllValues().get(1).password());
	}

	@Test
	void createDuplicateUserPropagatesConstraintViolation() {
		when(userMapper.toEntity(any())).thenReturn(new User());
		when(userRepository.save(any())).thenThrow(new DataIntegrityViolationException("duplicate login"));

		assertThatThrownBy(() -> service.create(new UserRequestDTO("john", "pw", "j@x.pl")))
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void defaultEncoderUsesCostFourteen() {
		UserServiceImpl fresh = new UserServiceImpl(userRepository, userMapper, applicationContext, jwtService);
		String hash = fresh.bCrypt.encode("x");
		assertThat(hash).startsWith("$2a$14$");
	}

	@Test
	void verifyReturnsTokenForAuthenticatedUser() {
		AuthenticationManager am = mock(AuthenticationManager.class);
		Authentication auth = mock(Authentication.class);
		when(applicationContext.getBean(AuthenticationManager.class)).thenReturn(am);
		when(am.authenticate(any(UsernamePasswordAuthenticationToken.class))).thenReturn(auth);
		when(auth.isAuthenticated()).thenReturn(true);
		when(jwtService.generateToken("john")).thenReturn("tok");

		LoginResponse r = service.verify(new UserRequestDTO("john", "pw", "e"));

		assertThat(r.token()).isEqualTo("tok");
	}

	@Test
	void verifyReturnsNullTokenWhenNotAuthenticated() {
		AuthenticationManager am = mock(AuthenticationManager.class);
		Authentication auth = mock(Authentication.class);
		when(applicationContext.getBean(AuthenticationManager.class)).thenReturn(am);
		when(am.authenticate(any())).thenReturn(auth);
		when(auth.isAuthenticated()).thenReturn(false);

		assertThat(service.verify(new UserRequestDTO("john", "pw", "e")).token()).isNull();
		verify(jwtService, never()).generateToken(any());
	}

	@Test
	void verifyPropagatesBadCredentialsAndIssuesNoToken() {
		AuthenticationManager am = mock(AuthenticationManager.class);
		when(applicationContext.getBean(AuthenticationManager.class)).thenReturn(am);
		when(am.authenticate(any())).thenThrow(new BadCredentialsException("bad"));

		assertThatThrownBy(() -> service.verify(new UserRequestDTO("john", "wrong", "e")))
				.isInstanceOf(BadCredentialsException.class);
		verify(jwtService, never()).generateToken(any());
	}

	@Test
	void createWithTakenLoginIsConflictAndSavesNothing() {
		when(userRepository.existsByLogin("john")).thenReturn(true);

		assertThatThrownBy(() -> service.create(new UserRequestDTO("john", "pw", "j@x.pl")))
				.isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class,
						x -> assertThat(x.getStatusCode().value()).isEqualTo(409));
		verify(userRepository, never()).save(any());
	}
}
