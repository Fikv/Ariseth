package fikv.ariseth.controllers;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import fikv.ariseth.dtos.NoteConflictResponse;
import fikv.ariseth.services.NoteConflictException;

/**
 * Handles only {@link NoteConflictException}; every other error keeps Spring's default
 * error body (server.error.include-message).
 */
@RestControllerAdvice
public class NoteConflictAdvice {

	@ExceptionHandler(NoteConflictException.class)
	public ResponseEntity<NoteConflictResponse> conflict(NoteConflictException e) {
		return ResponseEntity.status(HttpStatus.CONFLICT)
				.body(new NoteConflictResponse(e.getMessage(), e.getRemoteBody(), e.getRemoteRev()));
	}
}
