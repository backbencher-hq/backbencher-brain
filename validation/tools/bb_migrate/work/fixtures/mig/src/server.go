package src

import (
	"fmt"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"github.com/spf13/pflag"
	"net/http"
)

type Server struct {
	name string
}

func NewServer(name string) *Server {
	fmt.Println(name)
	return &Server{name: name}
}

func (s *Server) Start() error {
	_ = gin.New()
	_ = gorm.Open
	_ = pflag.Parse()
	_ = http.ListenAndServe
	return nil
}
