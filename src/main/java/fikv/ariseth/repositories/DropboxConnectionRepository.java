package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.DropboxConnection;

@RepositoryRestResource(exported = false)
public interface DropboxConnectionRepository extends JpaRepository<DropboxConnection, Long> {

	Optional<DropboxConnection> findByUserId(Long userId);

	@Query("select c.user.id from DropboxConnection c")
	List<Long> findAllUserIds();
}
